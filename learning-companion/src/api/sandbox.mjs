// Sandbox-API: Aufgabe holen (Katalog oder Assistent), prüfen, zurücksetzen, Status.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { findeLektion } from '../lernpfad.mjs';
import { XP } from '../spiel/xp.mjs';
import { KATALOG_SKILLS } from '../sandbox/katalog.mjs';
import { aufgabenPrompt, parseAufgabe, pruefPrompt, parsePruefung, saubereAusgabe } from '../sandbox/assistent.mjs';

export const MELDUNG_KEIN_DOCKER = 'Песочница пока не установлена';
export const MELDUNG_ASSISTENT = 'Помощник сейчас недоступен. Попробуй ещё раз.';
const MELDUNG_PRUEFUNG = 'Не получилось проверить. Попробуй ещё раз.';
const MAX_MERMAID = 10_000;
const startend = new Map(); // Aufgaben-ID -> laufender Container-Start (gleichzeitige Aufrufe teilen ihn)
const erzeugend = new Set(); // Lektions-IDs, für die gerade eine Aufgabe erzeugt wird

const fehler = (status, text) => Object.assign(new Error(text), { status });

// Öffentliche Sicht auf eine Aufgabe (ohne Prüfskript)
function sicht(zeile, a) {
  return {
    id: zeile.id, quelle: zeile.quelle, lektionId: zeile.lektion_id, skill: a.skill ?? null, umgebung: a.umgebung ?? null,
    titel: a.titel, beschreibung: a.beschreibung, punkte: a.punkte, hinweis: a.hinweis,
    mermaid: !!a.mermaid, startText: a.startText ?? '', xp: XP.sandbox, geloest: !!zeile.geloest_am,
  };
}

// Zeile -> volle Aufgabe (Katalog: mit Skripten)
function ladeAufgabe({ db, katalog }, id) {
  const z = db.prepare('SELECT * FROM sandbox_aufgaben WHERE id = ?').get(id);
  if (!z) return null;
  let d;
  try { d = JSON.parse(z.daten_json ?? '{}'); } catch { d = {}; }
  if (z.quelle === 'katalog') {
    const k = katalog.find((x) => x.id === d.katalogId);
    return k ? { zeile: z, aufgabe: k } : null;
  }
  return { zeile: z, aufgabe: { ...d, titel: d.titel ?? z.titel, setup: '' } };
}

function waehleKatalogAufgabe({ db, katalog }, skill) {
  const geloest = new Set(db.prepare("SELECT daten_json FROM sandbox_aufgaben WHERE quelle = 'katalog' AND geloest_am IS NOT NULL").all()
    .map((r) => { try { return JSON.parse(r.daten_json).katalogId; } catch { return null; } }));
  return katalog.find((k) => k.skill === skill && !geloest.has(k.id)) ?? null;
}

function zeileFuerKatalog({ db }, k, lektionId) {
  const alle = db.prepare("SELECT * FROM sandbox_aufgaben WHERE quelle = 'katalog'").all();
  const vorhanden = alle.find((z) => { try { return JSON.parse(z.daten_json).katalogId === k.id; } catch { return false; } });
  if (vorhanden) return vorhanden;
  const r = db.prepare("INSERT INTO sandbox_aufgaben (quelle, lektion_id, titel, daten_json) VALUES ('katalog', ?, ?, ?)")
    .run(lektionId, k.titel, JSON.stringify({ katalogId: k.id }));
  return db.prepare('SELECT * FROM sandbox_aufgaben WHERE id = ?').get(Number(r.lastInsertRowid));
}

// Container der Aufgabe: vorhandenen wiederverwenden, sonst starten (parallele Aufrufe warten auf denselben Start)
async function sichereContainer({ sandbox }, zeile, skriptAufgabe) {
  if (!startend.has(zeile.id)) {
    const da = sandbox.containerFuer(zeile.id);
    if (da) return da;
    const p = sandbox.starte(skriptAufgabe, zeile.id).then((r) => r.containerId).finally(() => startend.delete(zeile.id));
    startend.set(zeile.id, p);
  }
  try { return await startend.get(zeile.id); } catch (e) { console.error(`Sandbox: ${e.message}`); throw fehler(503, MELDUNG_KEIN_DOCKER); }
}

async function frageAssistent(ctx, text) {
  const { config } = ctx;
  const cwd = join(config.datenOrdner, 'arbeit', 'sandbox');
  mkdirSync(cwd, { recursive: true });
  let r;
  try {
    r = await ctx.lauf({
      claudeBin: config.claudeBin ?? 'claude', zeitzone: config.zeitzone, cwd, text, modell: 'sonnet', aufwand: 'medium',
      werkzeuge: '',
      verboten: ['Read', 'Grep', 'Glob'], // keine Werkzeuge: das Modell schreibt nur Text
    });
  } catch (e) { r = { text: '', fehler: String(e?.message ?? e) }; }
  if (r.fehler || !r.text?.trim()) throw fehler(502, MELDUNG_ASSISTENT);
  return r.text;
}

async function neueAufgabe(ctx, body) {
  const { db, lp, sandbox, katalog } = ctx; // sandbox auch über ctx in sichereContainer
  const lektion = typeof body.lektionId === 'string' ? findeLektion(lp, body.lektionId) : null;
  if (!lektion) throw fehler(404, 'Урок не найден');
  const docker = await sandbox.verfuegbar();

  // 1) Katalog (nur Skills git/linux, noch nicht gelöst)
  const k = KATALOG_SKILLS.includes(lektion.skill) ? waehleKatalogAufgabe({ db, katalog }, lektion.skill) : null;
  if (k) {
    if (!docker) throw fehler(503, MELDUNG_KEIN_DOCKER);
    const zeile = zeileFuerKatalog({ db }, k, lektion.id);
    const containerId = await sichereContainer(ctx, zeile, k);
    return { aufgabe: sicht(zeile, k), containerId };
  }

  // 2) vorhandene ungelöste Assistenten-Aufgabe dieser Lektion weiterverwenden (außer neu:true)
  if (body.neu !== true) {
    const z = db.prepare("SELECT id FROM sandbox_aufgaben WHERE quelle = 'assistent' AND lektion_id = ? AND geloest_am IS NULL ORDER BY id DESC LIMIT 1").get(lektion.id);
    const g = z && ladeAufgabe({ db, katalog }, z.id);
    if (g && (g.aufgabe.mermaid || docker)) {
      const containerId = g.aufgabe.mermaid ? null : await sichereContainer(ctx, g.zeile, null);
      return { aufgabe: sicht(g.zeile, g.aufgabe), containerId };
    }
  }

  // 3) Assistent erzeugt eine Aufgabe
  if (erzeugend.has(lektion.id)) throw fehler(409, 'Задание уже создаётся');
  erzeugend.add(lektion.id);
  try {
    const a = parseAufgabe(await frageAssistent(ctx, aufgabenPrompt(lektion)));
    if (!a) throw fehler(502, MELDUNG_ASSISTENT);
    if (!a.mermaid && !docker) throw fehler(503, MELDUNG_KEIN_DOCKER);
    const r = db.prepare("INSERT INTO sandbox_aufgaben (quelle, lektion_id, titel, daten_json) VALUES ('assistent', ?, ?, ?)")
      .run(lektion.id, a.titel, JSON.stringify(a));
    const zeile = db.prepare('SELECT * FROM sandbox_aufgaben WHERE id = ?').get(Number(r.lastInsertRowid));
    const containerId = a.mermaid ? null : await sichereContainer(ctx, zeile, null);
    return { aufgabe: sicht(zeile, a), containerId };
  } finally { erzeugend.delete(lektion.id); }
}

// Erste Lösung: +50 XP, einmal je Aufgabe; vom Assistenten erzeugte Aufgaben höchstens einmal je Lektion
// (sonst wäre XP-Farming durch ständig neue Aufgaben möglich)
export function markiereGeloest(db, zeile) {
  if (zeile.geloest_am) return 0;
  const zeit = new Date().toISOString();
  db.prepare('UPDATE sandbox_aufgaben SET geloest_am = ? WHERE id = ? AND geloest_am IS NULL').run(zeit, zeile.id);
  if (db.prepare("SELECT 1 FROM xp WHERE art = 'sandbox' AND bezug = ?").get(String(zeile.id))) return 0;
  if (zeile.quelle === 'assistent' && db.prepare(
    "SELECT 1 FROM xp x JOIN sandbox_aufgaben s ON CAST(s.id AS TEXT) = x.bezug WHERE x.art = 'sandbox' AND s.quelle = 'assistent' AND s.lektion_id IS ?").get(zeile.lektion_id)) return 0;
  db.prepare('INSERT INTO xp (zeit, art, punkte, bezug) VALUES (?, ?, ?, ?)').run(zeit, 'sandbox', XP.sandbox, String(zeile.id));
  return XP.sandbox;
}

async function pruefe(ctx, id, body) {
  const { db, sandbox } = ctx;
  const g = ladeAufgabe(ctx, id);
  if (!g) throw fehler(404, 'Задание не найдено');
  const { zeile, aufgabe } = g;
  let ergebnis;
  if (zeile.quelle === 'katalog') {
    const cid = sandbox.containerFuer(id);
    if (!cid || !(await sandbox.verfuegbar())) throw fehler(cid ? 503 : 409, cid ? MELDUNG_KEIN_DOCKER : 'Окружение не запущено. Открой задание заново.');
    ergebnis = await sandbox.pruefe(cid, aufgabe);
  } else {
    let eingabe;
    if (aufgabe.mermaid) {
      if (typeof body.mermaid !== 'string' || !body.mermaid.trim()) throw fehler(400, 'Нет текста диаграммы');
      if (body.mermaid.length > MAX_MERMAID) throw fehler(413, 'Текст слишком длинный');
      eingabe = body.mermaid;
    } else {
      const cid = sandbox.containerFuer(id);
      if (!cid) throw fehler(409, 'Окружение не запущено. Открой задание заново.');
      eingabe = saubereAusgabe(sandbox.verlauf(cid));
      if (!eingabe.trim()) throw fehler(409, 'В терминале пока ничего нет');
    }
    ergebnis = parsePruefung(await frageAssistent(ctx, pruefPrompt(aufgabe, eingabe)));
    if (!ergebnis) throw fehler(502, MELDUNG_PRUEFUNG);
  }
  const xp = ergebnis.ok ? markiereGeloest(db, zeile) : 0;
  return { ok: ergebnis.ok, punkte: ergebnis.punkte, xp, ...(ergebnis.notiz ? { notiz: ergebnis.notiz } : {}) };
}

async function setzeZurueck(ctx, id) {
  const { sandbox } = ctx;
  const g = ladeAufgabe(ctx, id);
  if (!g) throw fehler(404, 'Задание не найдено');
  if (g.aufgabe.mermaid) throw fehler(400, 'Для диаграммы сброс не нужен');
  if (!(await sandbox.verfuegbar())) throw fehler(503, MELDUNG_KEIN_DOCKER);
  const alt = sandbox.containerFuer(id);
  try {
    if (alt) return { containerId: (await sandbox.setzeZurueck(alt, g.aufgabe)).containerId };
    return { containerId: await sichereContainer(ctx, g.zeile, g.aufgabe.setup ? g.aufgabe : null) };
  } catch (e) { console.error(`Sandbox: ${e.message}`); throw fehler(503, MELDUNG_KEIN_DOCKER); }
}

// Gibt true zurück, wenn die Route hier behandelt wurde.
export async function behandleSandboxRoute(ctx, req, res, pfad) {
  const { json, leseJson } = ctx;
  const m = req.method;
  if (pfad === '/api/sandbox/status' && m === 'GET') {
    const docker = await ctx.sandbox.verfuegbar();
    json(res, 200, { docker, terminal: docker && !!ctx.terminalModul?.ws });
    return true;
  }
  if (pfad === '/api/sandbox/aufgabe' && m === 'POST') { json(res, 200, await neueAufgabe(ctx, await leseJson(req))); return true; }
  const p = pfad.match(/^\/api\/sandbox\/(\d+)\/(pruefen|zuruecksetzen)$/);
  if (p && m === 'POST') {
    const id = Number(p[1]);
    const body = await leseJson(req);
    json(res, 200, p[2] === 'pruefen' ? await pruefe(ctx, id, body) : await setzeZurueck(ctx, id));
    return true;
  }
  return false;
}
