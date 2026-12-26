// Chats mit dem Assistenten: Verlauf, Nachrichten (SSE), Kontext (Materialien, Gedächtnis, Obsidian).
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join, basename, resolve } from 'node:path';
import { APP_ORDNER } from '../config.mjs';
import { findeLektion } from '../lernpfad.mjs';
import { systemPrompt, kontextPrompt } from '../assistent/prompt.mjs';
import { trenneAuswertung } from '../assistent/auswertung.mjs';
import { besprechungXp, XP } from '../spiel/xp.mjs';
import { ortstag } from '../spiel/serie.mjs';
import { FRAGEN_WIEDERHOLUNG } from './status.mjs';
import { arbeitsOrdner } from './dateien.mjs';

const MODELLE = ['sonnet', 'opus'];
const AUFWAND = ['medium', 'high'];
const MAX_TEXT = 10_000;
export const FEHLER_MELDUNG = 'Помощник сейчас недоступен. Попробуй ещё раз.';
const laufend = new Set(); // Chat-IDs mit aktivem Lauf (ein Lauf je Chat)

// Pfadgebundene Regeln: Lesen nur im eigenen Chat-Ordner und im Obsidian-Ordner; Datenbank, Config u. a. gesperrt.
export function lesRegeln({ config, chatOrdner }) {
  const werkzeuge = ['Read', 'Grep', 'Glob'];
  const erlaubt = [];
  for (const ordner of [chatOrdner, config.vaultLesen].filter(Boolean)) {
    for (const w of werkzeuge) erlaubt.push(`${w}(/${resolve(ordner)}/**)`);
  }
  // Nie ein Muster, das arbeit/ abdeckt (gitignore-artig: `daten/*` träfe auch daten/arbeit/<id>/…, deny schlägt allow)
  const daten = resolve(config.datenOrdner);
  const gesperrt = [`${daten}/lern.db*`, `${daten}/lernpfad.json`, `${daten}/tmp/**`, `${daten}/sandbox/**`, `${resolve(APP_ORDNER, 'config')}/**`];
  const verboten = gesperrt.flatMap((g) => werkzeuge.map((w) => `${w}(/${g})`));
  return { erlaubt, verboten };
}

const jetztIso = () => new Date().toISOString();

function plusTage(tag, n) {
  const d = new Date(`${tag}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// ---------- Liste und Einzelabruf ----------

export function listeChats({ db, lp }) {
  const zeilen = db.prepare('SELECT id, art, lektion_id, titel, aktualisiert FROM chats ORDER BY aktualisiert DESC, id DESC').all();
  const out = { lektion: [], wiederholung: [], frei: [] };
  const gruppen = new Map();
  for (const z of zeilen) {
    const chat = { id: z.id, art: z.art, lektionId: z.lektion_id, titel: z.titel, aktualisiert: z.aktualisiert };
    if (z.art === 'lektion') {
      const l = findeLektion(lp, z.lektion_id);
      const ki = lp.kapitel.findIndex((k) => k.id === l?.kapitel);
      const schluessel = ki;
      if (!gruppen.has(schluessel)) {
        const g = { kapitelId: lp.kapitel[ki]?.id ?? null, kapitelNr: ki + 1 || null, titel: lp.kapitel[ki]?.titel ?? '', chats: [] };
        gruppen.set(schluessel, g);
        out.lektion.push(g);
      }
      gruppen.get(schluessel).chats.push(chat);
    } else out[z.art].push(chat);
  }
  out.lektion.sort((a, b) => (a.kapitelNr ?? 99) - (b.kapitelNr ?? 99));
  return out;
}

function chatDetail({ db, lp }, id) {
  const c = db.prepare('SELECT * FROM chats WHERE id = ?').get(id);
  if (!c) return null;
  const l = c.lektion_id ? findeLektion(lp, c.lektion_id) : null;
  const ki = l ? lp.kapitel.findIndex((k) => k.id === l.kapitel) : -1;
  const xpOffen = c.art === 'lektion' && !!c.lektion_id
    && !db.prepare("SELECT 1 FROM xp WHERE art = 'besprechung' AND bezug = ?").get(c.lektion_id);
  return {
    id: c.id, art: c.art, lektionId: c.lektion_id, titel: c.titel,
    lektionTitel: l?.titel ?? null, kapitelNr: ki >= 0 ? ki + 1 : null,
    modell: c.modell ?? 'sonnet', aufwand: c.aufwand ?? 'medium', xpOffen,
    nachrichten: db.prepare('SELECT rolle, text, zeit FROM nachrichten WHERE chat_id = ? ORDER BY id').all(id),
    materialien: db.prepare('SELECT id, name, mime FROM materialien WHERE chat_id = ? ORDER BY id').all(id),
  };
}

export function erstelleChat({ db, lp }, { art, lektionId }) {
  if (!['lektion', 'wiederholung', 'frei'].includes(art)) throw Object.assign(new Error('Unbekannte Art'), { status: 400 });
  let titel = 'Новый разговор';
  let lid = null;
  if (art !== 'frei') {
    const l = findeLektion(lp, lektionId);
    if (!l) throw Object.assign(new Error('Lektion unbekannt'), { status: 404 });
    lid = l.id;
    titel = art === 'wiederholung' ? `${l.titel} · повторение` : l.titel;
  }
  const t = jetztIso();
  const r = db.prepare('INSERT INTO chats (art, lektion_id, titel, modell, aufwand, erstellt, aktualisiert) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(art, lid, titel, 'sonnet', 'medium', t, t);
  return Number(r.lastInsertRowid);
}

// ---------- Kontext ----------

function obsidianNotizen(vault, lektion) {
  if (!vault) return [];
  const woerter = new Set();
  if (lektion.skill) woerter.add(String(lektion.skill).toLowerCase());
  for (const w of String(lektion.titel).toLowerCase().split(/[^\p{L}\p{N}]+/u)) if ([...w].length >= 4) woerter.add(w);
  const treffer = [];
  let gesehen = 0;
  const gehe = (ordner, tiefe) => {
    let eintraege;
    try { eintraege = readdirSync(ordner, { withFileTypes: true }); } catch { return; }
    for (const e of eintraege) {
      if (treffer.length >= 5 || gesehen > 5000) return;
      if (e.name.startsWith('.')) continue;
      if (e.isDirectory() && tiefe < 6) gehe(join(ordner, e.name), tiefe + 1);
      else if (e.isFile() && e.name.toLowerCase().endsWith('.md')) {
        gesehen++;
        const n = e.name.toLowerCase();
        if ([...woerter].some((w) => n.includes(w))) treffer.push(e.name.replace(/\.md$/i, ''));
      }
    }
  };
  gehe(vault, 0);
  return treffer;
}

export function baueKontext({ config, db, lp }, lektionId) {
  const l = findeLektion(lp, lektionId);
  if (!l) return null;
  return {
    lektionId: l.id, titel: l.titel,
    materialien: db.prepare('SELECT id, name, mime FROM materialien WHERE lektion_id = ? ORDER BY id').all(l.id),
    gedaechtnis: db.prepare('SELECT art, text, zeit FROM gedaechtnis WHERE lektion_id = ? ORDER BY id DESC LIMIT 10').all(l.id),
    obsidian: obsidianNotizen(config.vaultLesen, l),
  };
}

// ---------- Nachricht (SSE) ----------

function gedaechtnisFuer(db, chat) {
  const sql = chat.lektion_id
    ? ['SELECT art, text FROM gedaechtnis WHERE lektion_id = ? OR art = \'luecke\' ORDER BY id DESC LIMIT 10', [chat.lektion_id]]
    : ['SELECT art, text FROM gedaechtnis WHERE art = \'luecke\' ORDER BY id DESC LIMIT 10', []];
  return db.prepare(sql[0]).all(...sql[1]).reverse();
}

function speichereAuswertung({ db, chat, auswertung, zeitzone }) {
  const zeit = jetztIso();
  let xp = 0;
  const luecken = [];
  if (!auswertung) return { xp, luecken };
  const ins = db.prepare('INSERT INTO gedaechtnis (lektion_id, art, text, zeit) VALUES (?, ?, ?, ?)');
  if (typeof auswertung.tagebuch === 'string' && auswertung.tagebuch.trim()) {
    ins.run(chat.lektion_id ?? null, 'tagebuch', auswertung.tagebuch.trim().slice(0, 500), zeit);
  }
  if (Array.isArray(auswertung.luecken)) {
    for (const t of auswertung.luecken.slice(0, 5)) {
      if (typeof t === 'string' && t.trim()) {
        const text = t.trim().slice(0, 200);
        ins.run(chat.lektion_id ?? null, 'luecke', text, zeit);
        luecken.push(text);
      }
    }
  }
  // Kontrolle -> XP (einmal pro Lektion, nur Lektions-Chats); Werte werden begrenzt
  const k = auswertung.kontrolle;
  if (chat.art === 'lektion' && chat.lektion_id && k && typeof k === 'object') {
    const gestellt = Math.min(5, Math.max(0, Math.trunc(Number(k.gestellt))));
    const richtig = Math.min(gestellt, Math.max(0, Math.trunc(Number(k.richtig))));
    if (Number.isFinite(gestellt) && Number.isFinite(richtig) && gestellt > 0) {
      // Einmal pro Lektion, aber zählt das beste Ergebnis: ein späteres, besseres hebt die XP nur um die Differenz (max. 40 gesamt)
      const neu = besprechungXp(gestellt, richtig);
      const alt = db.prepare("SELECT id, punkte FROM xp WHERE art = 'besprechung' AND bezug = ?").get(chat.lektion_id);
      if (!alt) {
        xp = neu;
        db.prepare('INSERT INTO xp (zeit, art, punkte, bezug) VALUES (?, ?, ?, ?)').run(zeit, 'besprechung', xp, chat.lektion_id);
      } else if (neu > alt.punkte) {
        xp = neu - alt.punkte;
        db.prepare('UPDATE xp SET punkte = ? WHERE id = ?').run(neu, alt.id);
      }
    }
  }
  // Wiederholung: 3 Fragen, ab 2 richtig +30 XP und erledigt (einmal je Wiederholung); sonst bleibt sie fällig
  if (chat.art === 'wiederholung' && chat.lektion_id && k && typeof k === 'object') {
    const gestellt = Math.min(5, Math.max(0, Math.trunc(Number(k.gestellt))));
    const richtig = Math.min(gestellt, Math.max(0, Math.trunc(Number(k.richtig))));
    const w = db.prepare('SELECT id FROM wiederholungen WHERE lektion_id = ? AND erledigt_am IS NULL AND faellig_am <= ? ORDER BY id LIMIT 1').get(chat.lektion_id, ortstag(zeit, zeitzone));
    if (w && gestellt === FRAGEN_WIEDERHOLUNG && richtig >= 2 && !db.prepare("SELECT 1 FROM xp WHERE art = 'wiederholung' AND bezug = ?").get(String(w.id))) {
      xp = XP.wiederholung;
      db.prepare('INSERT INTO xp (zeit, art, punkte, bezug) VALUES (?, ?, ?, ?)').run(zeit, 'wiederholung', xp, String(w.id));
      db.prepare('UPDATE wiederholungen SET erledigt_am = ? WHERE id = ?').run(zeit, w.id);
    }
  }
  return { xp, luecken };
}

// Neue Wiederholung nur, wenn es für die Lektion noch nie eine gab oder dieser Lauf ein Kontrollergebnis hatte (Schutz gegen XP-Farming)
function planeWiederholung(db, chat, auswertung, zeitzone) {
  if (chat.art !== 'lektion' || !chat.lektion_id) return;
  const k = auswertung?.kontrolle;
  const hatKontrolle = !!k && typeof k === 'object' && Number(k.gestellt) > 0;
  if (!hatKontrolle && db.prepare('SELECT 1 FROM wiederholungen WHERE lektion_id = ?').get(chat.lektion_id)) return;
  if (db.prepare('SELECT 1 FROM wiederholungen WHERE lektion_id = ? AND erledigt_am IS NULL').get(chat.lektion_id)) return;
  db.prepare('INSERT INTO wiederholungen (lektion_id, faellig_am) VALUES (?, ?)')
    .run(chat.lektion_id, plusTage(ortstag(jetztIso(), zeitzone), 3));
}

async function sendeNachricht(ctx, req, res, id) {
  const { config, db, lp, lauf, leseJson, json } = ctx;
  const chat = db.prepare('SELECT * FROM chats WHERE id = ?').get(id);
  if (!chat) return json(res, 404, { fehler: 'Разговор не найден' });
  const body = await leseJson(req);
  if (!body || typeof body !== 'object' || Array.isArray(body)) return json(res, 400, { fehler: 'Неверный запрос' });
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (!text) return json(res, 400, { fehler: 'Пустое сообщение' });
  if (text.length > MAX_TEXT) return json(res, 413, { fehler: 'Сообщение слишком длинное' });
  if (laufend.has(id)) return json(res, 409, { fehler: 'Помощник ещё отвечает' });
  const modell = MODELLE.includes(body.modell) ? body.modell : (chat.modell ?? 'sonnet');
  const aufwand = AUFWAND.includes(body.aufwand) ? body.aufwand : (chat.aufwand ?? 'medium');
  const ids = Array.isArray(body.materialIds) ? body.materialIds.map(Number).filter(Number.isInteger) : [];
  const neu = ids.length
    ? db.prepare(`SELECT id, name, datei FROM materialien WHERE chat_id = ? AND id IN (${ids.map(() => '?').join(',')})`).all(id, ...ids)
    : [];

  // Nachricht des Nutzers sofort speichern (bleibt auch bei Fehler erhalten)
  const t0 = jetztIso();
  db.prepare('INSERT INTO nachrichten (chat_id, rolle, text, zeit) VALUES (?, ?, ?, ?)').run(id, 'user', text, t0);
  const erste = db.prepare("SELECT COUNT(*) AS n FROM nachrichten WHERE chat_id = ? AND rolle = 'user'").get(id).n === 1;
  db.prepare('UPDATE chats SET modell = ?, aufwand = ?, aktualisiert = ?, titel = CASE WHEN ? AND art = \'frei\' THEN ? ELSE titel END WHERE id = ?')
    .run(modell, aufwand, t0, erste ? 1 : 0, text.slice(0, 50), id);

  // Prompt: erste Nachricht (ohne Session) mit Kontext, sonst nur Text + neue Dateien
  let prompt = text;
  if (!chat.session_id) {
    const alle = db.prepare('SELECT name, datei FROM materialien WHERE chat_id = ? ORDER BY id').all(id);
    const kontext = kontextPrompt({
      art: chat.art, lektion: chat.lektion_id ? findeLektion(lp, chat.lektion_id) : null,
      gedaechtnis: gedaechtnisFuer(db, chat), materialien: alle.map((m) => ({ name: m.name, pfad: basename(m.datei) })),
    });
    prompt = `${kontext}\n\n${text}`;
  } else if (neu.length) {
    prompt = `${text}\n\nПрикреплённые файлы (читай через Read):\n${neu.map((m) => `- ${m.name}: ${basename(m.datei)}`).join('\n')}`;
  }

  res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' });
  const sende = (ereignis, daten) => {
    if (res.writableEnded || res.destroyed) return;
    try { res.write(`event: ${ereignis}\ndata: ${JSON.stringify(daten)}\n\n`); } catch { /* Client weg */ }
  };

  const cwd = arbeitsOrdner(config, id);
  mkdirSync(cwd, { recursive: true });
  laufend.add(id);
  let r;
  try {
    r = await lauf({
      claudeBin: config.claudeBin ?? 'claude', zeitzone: config.zeitzone, cwd, text: prompt, sessionId: chat.session_id ?? undefined,
      modell, aufwand, obsidianOrdner: config.vaultLesen || undefined, systemPrompt: systemPrompt(), ...lesRegeln({ config, chatOrdner: cwd }),
    }, (d) => sende('delta', { text: d }));
  } catch (e) {
    r = { text: '', sessionId: null, fehler: String(e?.message ?? e) };
  } finally {
    laufend.delete(id);
  }

  if (r.fehler) {
    sende('fehler', { meldung: FEHLER_MELDUNG });
    return res.end();
  }
  let sichtbar, xp, luecken;
  try {
    const t = trenneAuswertung(r.text);
    sichtbar = t.sichtbar;
    ({ xp, luecken } = speichereAuswertung({ db, chat, auswertung: t.auswertung, zeitzone: config.zeitzone }));
    planeWiederholung(db, chat, t.auswertung, config.zeitzone);
    db.prepare('INSERT INTO nachrichten (chat_id, rolle, text, zeit) VALUES (?, ?, ?, ?)').run(id, 'assistant', sichtbar, jetztIso());
    db.prepare('UPDATE chats SET session_id = COALESCE(?, session_id), aktualisiert = ? WHERE id = ?').run(r.sessionId ?? null, jetztIso(), id);
  } catch {
    sende('fehler', { meldung: FEHLER_MELDUNG });
    return res.end();
  }
  sende('fertig', { text: sichtbar, xp, luecken });
  res.end();
}

// ---------- Löschen ----------

// Löscht Chat, Nachrichten, Materialien-Zeilen und den Arbeitsordner. Gedächtnis und XP bleiben.
// → 'ok' | 'fehlt' | 'laeuft'
export function loescheChat({ config, db }, id) {
  if (!Number.isSafeInteger(id) || id < 1) return 'fehlt';
  if (!db.prepare('SELECT 1 FROM chats WHERE id = ?').get(id)) return 'fehlt';
  if (laufend.has(id)) return 'laeuft';
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM nachrichten WHERE chat_id = ?').run(id);
    db.prepare('DELETE FROM materialien WHERE chat_id = ?').run(id);
    db.prepare('DELETE FROM chats WHERE id = ?').run(id);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  // Ordner nur löschen, wenn er exakt <datenOrdner>/arbeit/<Ziffern-ID> ist
  const basis = resolve(config.datenOrdner, 'arbeit');
  const ordner = resolve(arbeitsOrdner(config, id));
  if (ordner === join(basis, String(id))) rmSync(ordner, { recursive: true, force: true });
  return 'ok';
}

// ---------- Routing ----------

// Gibt true zurück, wenn die Route hier behandelt wurde.
export async function behandleChatRoute(ctx, req, res, pfad) {
  const { db, lp, config, leseJson, json } = ctx;
  const m = req.method;
  if (pfad === '/api/chats' && m === 'GET') { json(res, 200, listeChats({ db, lp })); return true; }
  if (pfad === '/api/chats' && m === 'POST') {
    const b = await leseJson(req);
    const id = erstelleChat({ db, lp }, { art: b.art, lektionId: b.lektionId });
    json(res, 200, chatDetail({ db, lp }, id));
    return true;
  }
  const wdh = pfad.match(/^\/api\/wiederholung\/([^/]+)$/);
  if (wdh && m === 'POST') {
    const id = erstelleChat({ db, lp }, { art: 'wiederholung', lektionId: wdh[1] });
    json(res, 200, chatDetail({ db, lp }, id));
    return true;
  }
  const einzel = pfad.match(/^\/api\/chats\/(\d+)$/);
  if (einzel && m === 'GET') {
    const d = chatDetail({ db, lp }, Number(einzel[1]));
    json(res, d ? 200 : 404, d ?? { fehler: 'Разговор не найден' });
    return true;
  }
  if (einzel && m === 'DELETE') {
    const r = loescheChat({ config, db }, Number(einzel[1]));
    if (r === 'fehlt') json(res, 404, { fehler: 'Разговор не найден' });
    else if (r === 'laeuft') json(res, 409, { fehler: 'Помощник ещё отвечает' });
    else json(res, 200, { ok: true });
    return true;
  }
  const nachricht = pfad.match(/^\/api\/chats\/(\d+)\/nachricht$/);
  if (nachricht && m === 'POST') { await sendeNachricht(ctx, req, res, Number(nachricht[1])); return true; }
  const kontext = pfad.match(/^\/api\/kontext\/([^/]+)$/);
  if (kontext && m === 'GET') {
    const k = baueKontext({ config, db, lp }, kontext[1]);
    json(res, k ? 200 : 404, k ?? { fehler: 'Lektion unbekannt' });
    return true;
  }
  return false;
}
