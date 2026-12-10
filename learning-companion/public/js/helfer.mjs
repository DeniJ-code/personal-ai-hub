// Seite „Помощник“: Verlauf links, Chat in der Mitte, Kontext einklappbar. Nur DOM-Knoten, kein innerHTML mit Daten.
import { initThema } from './thema.mjs';
import { rendereMarkdown, versteckeAuswertung } from './markdown.mjs';
import { rendereMermaidBloecke } from './mermaid-render.mjs';
import { startAufnahme, aufnahmeMoeglich } from './aufnahme.mjs';

const $ = (id) => document.getElementById(id);
const zahl = new Intl.NumberFormat('ru-RU');
const datum = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', timeZone: 'Europe/Vienna' });

function el(tag, attrs = {}, ...kinder) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v; else e.setAttribute(k, v);
  }
  for (const k of kinder) e.append(k);
  return e;
}
const api = async (pfad, opt) => {
  const r = await fetch(pfad, opt);
  const daten = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(daten.fehler ?? 'Ошибка');
  return daten;
};
const postJson = (pfad, d) => api(pfad, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(d) });

// Zustand: chat = geladener Chat (oder null = neu, wird beim ersten Senden angelegt)
const z = { chat: null, neu: { art: 'frei', lektionId: null }, modell: 'sonnet', aufwand: 'medium', anhang: [], laufend: new Set(), ctxOffen: false, aufnahme: null };

// ---------- Kopf (Serie/Rang) ----------
async function kopf() {
  try {
    const s = await api('/api/status');
    $('serie').textContent = `${s.serie.tage} дн. подряд`;
    $('rang').textContent = `${s.rang.name} · ${zahl.format(s.xp)} XP`;
    return s;
  } catch { return null; }
}

// ---------- Verlauf ----------
const PAPIERKORB = 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3';
function chatKnopf(c, meta) {
  const b = el('button', { type: 'button', class: 'hf-chat' + (z.chat?.id === c.id ? ' aktiv' : '') },
    el('span', { class: 't' }, c.titel || 'Без названия'), el('span', { class: 'm' }, meta));
  b.addEventListener('click', () => oeffne(c.id));
  const weg = el('button', { type: 'button', class: 'hf-loeschen', 'aria-label': 'Удалить разговор', title: 'Удалить разговор' });
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [k, v] of Object.entries({ width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'aria-hidden': 'true' })) svg.setAttribute(k, v);
  const pfad = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  pfad.setAttribute('d', PAPIERKORB);
  svg.append(pfad);
  weg.append(svg);
  weg.addEventListener('click', () => loescheGespraech(c.id));
  return el('div', { class: 'hf-chat-zeile' }, b, weg);
}
async function loescheGespraech(id) {
  if (!confirm('Удалить этот разговор?')) return;
  try {
    await api(`/api/chats/${id}`, { method: 'DELETE' });
  } catch (e) { hinweis(e.message); return; }
  if (z.chat?.id === id) neuesGespraech();
  verlaufLaden();
}
async function verlaufLaden() {
  const l = await api('/api/chats');
  const wurzel = $('verlauf');
  wurzel.replaceChildren();
  const gruppe = (titel, chats, meta) => {
    if (!chats.length) return;
    wurzel.append(el('div', { class: 'hf-gruppe' }, el('h2', {}, titel), ...chats.map((c) => chatKnopf(c, meta(c)))));
  };
  const wann = (c) => datum.format(new Date(c.aktualisiert));
  for (const g of l.lektion) gruppe(`ГЛАВА ${g.kapitelNr} · ${g.titel.toUpperCase()}`, g.chats, wann);
  gruppe('ПОВТОРЕНИЕ', l.wiederholung, wann);
  gruppe('СВОБОДНЫЕ ВОПРОСЫ', l.frei, wann);
  return l;
}

// ---------- Nachrichten ----------
function pruefungSeparieren(blase, xpOffen) {
  // Letzter Absatz mit Fragezeichen = Kontrollfrage -> eigener Rahmen
  const letzte = blase.lastElementChild;
  if (!letzte || letzte.tagName !== 'P' || !/\?\s*$/.test(letzte.textContent)) return;
  const rahmen = el('div', { class: 'hf-pruefung' }, el('span', { class: 'etikett' }, xpOffen ? 'ПРОВЕРКА · до +40 XP' : 'ПРОВЕРКА'));
  letzte.replaceWith(rahmen);
  rahmen.append(letzte);
}

function assistentBlase(text, { fertig = true } = {}) {
  const blase = el('div', { class: 'hf-blase' });
  blase.append(rendereMarkdown(text));
  const zeile = el('div', { class: 'hf-zeile' }, el('div', { class: 'hf-abzeichen', 'aria-hidden': 'true' }, 'П'), blase);
  return { zeile, blase };
}

async function zeigeAssistent(text, xpOffen) {
  const { zeile, blase } = assistentBlase(text);
  if (z.chat?.art === 'lektion') pruefungSeparieren(blase, xpOffen);
  $('nachrichten').append(zeile);
  await rendereMermaidBloecke(blase);
  scrolleUnten();
}
const zeigeMein = (text) => { $('nachrichten').append(el('div', { class: 'hf-meine' }, text)); scrolleUnten(); };
const scrolleUnten = () => { const n = $('nachrichten'); n.scrollTop = n.scrollHeight; };

function kopfAnzeige() {
  $('senden').disabled = !!(z.chat && z.laufend.has(z.chat.id));
  const c = z.chat;
  const art = c?.art ?? z.neu.art;
  $('titel').textContent = c?.titel ?? (art === 'frei' ? 'Новый разговор' : (z.neu.titel ?? 'Новый разговор'));
  $('untertitel').textContent = art === 'frei' ? 'Свободный вопрос'
    : `${c?.kapitelNr ? `Глава ${c.kapitelNr} · ` : ''}${art === 'wiederholung' ? 'повторение' : 'разбор урока'}`;
  const xp = $('xp-pille');
  xp.hidden = !(c?.xpOffen ?? (z.neu.art === 'lektion'));
  xp.textContent = '+20…40 XP за проверку';
  $('ctx-knopf').hidden = !(c?.lektionId ?? z.neu.lektionId);
  $('ctx-knopf').textContent = z.ctxOffen ? 'Скрыть контекст' : 'Контекст урока';
  $('ctx-knopf').setAttribute('aria-expanded', String(z.ctxOffen));
  $('ctx').hidden = !z.ctxOffen;
  for (const b of document.querySelectorAll('.hf-modell button')) {
    b.setAttribute('aria-pressed', String(b.dataset.modell === z.modell));
  }
}

async function oeffne(id) {
  z.chat = await api(`/api/chats/${id}`);
  z.modell = z.chat.modell; z.aufwand = z.chat.aufwand;
  z.anhang = [];
  zeigeAnhang();
  $('nachrichten').replaceChildren();
  for (const n of z.chat.nachrichten) {
    if (n.rolle === 'user') zeigeMein(n.text); else await zeigeAssistent(n.text, false);
  }
  if (!z.chat.nachrichten.length) intro();
  kopfAnzeige();
  if (z.ctxOffen) await kontextLaden();
  verlaufLaden();
}

function intro() {
  const art = z.chat?.art ?? z.neu.art;
  if (art === 'frei') return;
  const t = art === 'wiederholung' ? 'Привет! Ответь на контрольные вопросы по этой теме — напиши «готов», и начнём.'
    : 'Привет! Расскажи в двух предложениях, о чём был урок.';
  $('nachrichten').append(assistentBlase(t).zeile);
}

function neuesGespraech(art = 'frei', lektionId = null, titel = null) {
  z.chat = null; z.neu = { art, lektionId, titel }; z.modell = 'sonnet'; z.aufwand = 'medium'; z.anhang = [];
  zeigeAnhang();
  $('nachrichten').replaceChildren();
  intro();
  kopfAnzeige();
  if (z.ctxOffen) kontextLaden();
  for (const b of document.querySelectorAll('.hf-chat.aktiv')) b.classList.remove('aktiv');
}

async function sicherChat() {
  if (z.chat) return z.chat;
  const d = await postJson('/api/chats', { art: z.neu.art, lektionId: z.neu.lektionId ?? undefined });
  z.chat = d;
  kopfAnzeige();
  return d;
}

// ---------- Kontext ----------
async function kontextLaden() {
  const lid = z.chat?.lektionId ?? z.neu.lektionId;
  const wurzel = $('ctx');
  wurzel.replaceChildren();
  if (!lid) return;
  let k;
  try { k = await api(`/api/kontext/${encodeURIComponent(lid)}`); } catch { return; }
  const chips = (liste) => el('div', { class: 'chips' }, ...(liste.length ? liste : ['—']).map((t) => el('span', { class: 'chip' }, t)));
  wurzel.append(
    el('div', {}, el('h2', {}, 'МАТЕРИАЛЫ'), chips(k.materialien.map((m) => m.name))),
    el('div', {}, el('h2', {}, 'ПОМОЩНИК ПОМНИТ'), el('p', {}, k.gedaechtnis.length ? k.gedaechtnis.map((g) => g.text).join(' · ') : '—')),
    el('div', {}, el('h2', {}, 'ИЗ OBSIDIAN'), chips(k.obsidian.map((n) => `«${n}»`))),
  );
}

// ---------- Anhang ----------
function zeigeAnhang() {
  const a = $('anhang');
  a.hidden = !z.anhang.length;
  a.replaceChildren(...z.anhang.map((m) => el('span', { class: 'chip' }, m.name)));
}

async function hochladen(datei) {
  try {
    const chat = await sicherChat();
    const r = await fetch(`/api/dateien?chatId=${chat.id}`, { method: 'POST', body: (() => { const f = new FormData(); f.append('datei', datei, datei.name); return f; })() });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.fehler ?? 'Не удалось загрузить файл');
    z.anhang.push(d);
    zeigeAnhang();
  } catch (e) {
    hinweis(e.message);
  }
}

function hinweis(text) {
  const f = $('frage');
  const alt = f.placeholder;
  f.placeholder = text;
  setTimeout(() => { f.placeholder = alt; }, 4000);
}

// ---------- Senden (SSE) ----------
function sseEreignisse(puffer) {
  const teile = puffer.split('\n\n');
  const rest = teile.pop();
  const ev = teile.map((b) => {
    const e = /^event: (.*)$/m.exec(b)?.[1];
    const d = /^data: (.*)$/m.exec(b)?.[1];
    try { return { e, d: JSON.parse(d) }; } catch { return null; }
  }).filter(Boolean);
  return { ev, rest };
}

async function senden(text) {
  if (!text.trim() || (z.chat && z.laufend.has(z.chat.id))) return;
  let chat;
  try { chat = await sicherChat(); } catch (e) { return hinweis(e.message); }
  const id = chat.id;
  const aktuell = () => z.chat?.id === id; // läuft die Antwort noch im sichtbaren Chat?
  z.laufend.add(id);
  $('senden').disabled = true;
  zeigeMein(text);
  const materialIds = z.anhang.map((m) => m.id);
  z.anhang = []; zeigeAnhang();
  const { zeile, blase } = assistentBlase('…');
  $('nachrichten').append(zeile);
  scrolleUnten();
  let gesammelt = '';
  try {
    const r = await fetch(`/api/chats/${id}/nachricht`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text, materialIds, modell: z.modell, aufwand: z.aufwand }),
    });
    if (!r.ok || !r.body) throw new Error((await r.json().catch(() => ({}))).fehler ?? 'Ошибка');
    const leser = r.body.getReader();
    const dec = new TextDecoder();
    let puffer = '';
    let fertig = null, fehler = null;
    for (;;) {
      const { value, done } = await leser.read();
      if (done) break;
      puffer += dec.decode(value, { stream: true });
      const { ev, rest } = sseEreignisse(puffer);
      puffer = rest;
      for (const { e, d } of ev) {
        if (e === 'delta') {
          gesammelt += d.text;
          if (aktuell()) { blase.replaceChildren(rendereMarkdown(versteckeAuswertung(gesammelt))); scrolleUnten(); }
        } else if (e === 'fertig') fertig = d;
        else if (e === 'fehler') fehler = d.meldung;
      }
    }
    zeile.remove();
    if (aktuell()) {
      if (fehler || !fertig) {
        $('nachrichten').append(el('div', { class: 'hf-fehler', role: 'alert' }, fehler ?? 'Помощник сейчас недоступен. Попробуй ещё раз.'));
      } else {
        await zeigeAssistent(fertig.text, z.chat.xpOffen);
        if (fertig.xp > 0) { $('nachrichten').append(el('div', { class: 'hf-fehler', style: 'color:var(--ok)' }, `+${fertig.xp} XP за проверку`)); z.chat.xpOffen = false; }
        scrolleUnten();
      }
    }
  } catch (e) {
    zeile.remove();
    if (aktuell()) $('nachrichten').append(el('div', { class: 'hf-fehler', role: 'alert' }, e.message));
  } finally {
    z.laufend.delete(id);
    $('senden').disabled = !!(z.chat && z.laufend.has(z.chat.id));
    kopfAnzeige();
    kopf();
    verlaufLaden();
  }
}

// ---------- Start ----------
async function start() {
  initThema($('thema-knopf'));
  const s = await kopf();
  const l = await verlaufLaden().catch(() => ({ lektion: [], wiederholung: [], frei: [] }));
  const p = new URLSearchParams(location.search);
  if (p.get('lektion')) {
    const lid = p.get('lektion');
    const vorhanden = l.lektion.flatMap((g) => g.chats).find((c) => c.lektionId === lid);
    if (vorhanden) await oeffne(vorhanden.id);
    else neuesGespraech('lektion', lid, s?.kapitel.flatMap((k) => k.lektionen).find((x) => x.id === lid)?.titel ?? null);
  } else if (p.get('wiederholung')) {
    const w = s?.wiederholungFaellig.find((x) => String(x.id) === p.get('wiederholung'));
    if (w) {
      const vorhanden = l.wiederholung.find((c) => c.lektionId === w.lektionId);
      if (vorhanden) await oeffne(vorhanden.id); else neuesGespraech('wiederholung', w.lektionId, `${w.titel} · повторение`);
    } else neuesGespraech();
  } else neuesGespraech();
}

$('neu').addEventListener('click', () => neuesGespraech());
$('formular').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = $('frage');
  const t = f.value;
  f.value = '';
  senden(t);
});
$('anhaengen').addEventListener('click', () => $('datei').click());
$('datei').addEventListener('change', async (e) => {
  const d = e.target.files[0];
  e.target.value = '';
  if (d) await hochladen(d);
});
$('ctx-knopf').addEventListener('click', async () => { z.ctxOffen = !z.ctxOffen; kopfAnzeige(); if (z.ctxOffen) await kontextLaden(); });
for (const b of document.querySelectorAll('.hf-modell button')) {
  b.addEventListener('click', () => { z.modell = b.dataset.modell; z.aufwand = b.dataset.aufwand; kopfAnzeige(); });
}
// Spracheingabe: Abschnitte werden schon während der Aufnahme erkannt und grau/kursiv im Eingabefeld gezeigt.
function sitzungsId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => x.toString(16).padStart(2, '0')).join('');
}
async function sendeAbschnitt(a, blob, typ, nr) {
  const r = await fetch(`/api/sprache/teil?sitzung=${a.id}&nr=${nr}`, { method: 'POST', headers: { 'content-type': typ }, body: blob });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.fehler ?? 'Не удалось распознать запись');
  a.texte.set(nr, d.text ?? '');
  const f = $('frage');
  f.value = [a.basis, ...[...a.texte.keys()].sort((x, y) => x - y).map((k) => a.texte.get(k))].filter(Boolean).join(' ');
}
$('mikro').addEventListener('click', async () => {
  const knopf = $('mikro');
  const f = $('frage');
  if (z.aufnahme) {
    const a = z.aufnahme; z.aufnahme = null;
    knopf.setAttribute('aria-pressed', 'false');
    knopf.disabled = true;
    try {
      await a.rec.stop();
      await Promise.allSettled(a.uploads);
      const r = await fetch('/api/sprache/ende', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sitzung: a.id }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.fehler ?? 'Не удалось распознать запись');
      f.value = [a.basis, d.text].filter(Boolean).join(' ');
      if (d.unvollstaendig) hinweis('Часть записи не распознана');
    } catch (e) { hinweis(e.message); } finally {
      f.readOnly = false; f.classList.remove('vorlaeufig'); knopf.disabled = false; f.focus();
    }
    return;
  }
  if (!aufnahmeMoeglich()) return hinweis('Запись голоса не поддерживается в этом браузере');
  try {
    const a = { id: sitzungsId(), basis: f.value.trim(), texte: new Map(), uploads: [], rec: null };
    a.rec = await startAufnahme((blob, typ, nr) => { const p = sendeAbschnitt(a, blob, typ, nr); p.catch(() => {}); a.uploads.push(p); });
    z.aufnahme = a;
    f.readOnly = true; f.classList.add('vorlaeufig');
    knopf.setAttribute('aria-pressed', 'true');
    hinweis('Идёт запись… нажми на микрофон ещё раз');
  } catch (e) { hinweis(e.message); }
});

start();
