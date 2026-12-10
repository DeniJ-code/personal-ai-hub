// Seite „Песочница“: Aufgabe + Checkliste links, Terminal (xterm) rechts bzw. Mermaid-Editor mit Vorschau.
// Nur DOM-Knoten und textContent, kein innerHTML mit Daten.
import { initThema } from './thema.mjs';
import { ladeMermaid } from './mermaid-render.mjs';

const $ = (id) => document.getElementById(id);
function el(tag, attrs = {}, ...kinder) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (k === 'class') e.className = v; else e.setAttribute(k, v); }
  for (const k of kinder) e.append(k);
  return e;
}
const api = async (pfad, opt) => {
  const r = await fetch(pfad, opt);
  const daten = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(daten.fehler ?? 'Ошибка'), { status: r.status });
  return daten;
};
const postJson = (pfad, d = {}) => api(pfad, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(d) });

initThema($('thema-knopf'));
const inhalt = $('inhalt');
window.addEventListener('resize', () => z.fit?.fit()); // genau ein Listener
const z = { fit: null, aufgabe: null, containerId: null, term: null, ws: null, ergebnis: null };

async function kopf() {
  try {
    const s = await api('/api/status');
    $('serie').textContent = `${s.serie.tage} дн.`;
    $('rang').textContent = `${s.rang.name} · ${s.xp} XP`;
    return s;
  } catch { return null; }
}

function script(src) {
  return new Promise((ok) => {
    const s = document.createElement('script');
    s.src = src; s.onload = () => ok(true); s.onerror = () => ok(false);
    document.head.append(s);
  });
}

// ---------- Links: Aufgabe, Checkliste, Knöpfe ----------
function linkeSeite() {
  const a = z.aufgabe;
  const punkte = el('div', { class: 'sb-karte' }, el('span', { class: 'sb-kopf' }, 'Проверка'));
  const liste = z.ergebnis ?? a.punkte.map((t) => ({ text: t, ok: null }));
  for (const p of liste) {
    punkte.append(el('span', { class: `sb-punkt ${p.ok === true ? 'ok' : p.ok === false && z.ergebnis ? 'nein' : ''}` }, `${p.ok === true ? '✓' : '○'} ${p.text}`));
  }
  const meldung = el('span', { class: 'klein', role: 'status', id: 'meldung' });
  const hinweisBox = el('div', { class: 'sb-hinweis', id: 'hinweis', hidden: '' }, a.hinweis);
  const pruefen = el('button', { type: 'button', class: 'btn primaer', id: 'pruefen' }, 'Проверить');
  const hinweis = el('button', { type: 'button', class: 'btn zweit' }, 'Подсказка');
  hinweis.addEventListener('click', () => { hinweisBox.hidden = !hinweisBox.hidden; });
  pruefen.addEventListener('click', () => pruefe(pruefen, meldung));
  punkte.append(el('div', { class: 'sb-knoepfe' }, pruefen, hinweis), hinweisBox, meldung);

  const tag = `ПРАКТИКА${a.skill ? ` · ${a.skill.toUpperCase()}` : ''} · +${a.xp} XP${a.geloest ? ' · решено' : ''}`;
  return el('aside', { class: 'sb-links' },
    el('div', { class: 'sb-karte' }, el('span', { class: 'sb-tag' }, tag), el('h1', {}, a.titel), el('span', { class: 'sb-text' }, a.beschreibung)),
    punkte,
    el('span', { class: 'klein' }, 'Отдельное окружение: ничего на сервере не сломаешь. «Сбросить» начинает задание заново.'));
}

async function pruefe(knopf, meldung) {
  knopf.disabled = true;
  meldung.textContent = 'Проверяю…';
  try {
    const body = z.aufgabe.mermaid ? { mermaid: $('mm-text').value } : {};
    const r = await postJson(`/api/sandbox/${z.aufgabe.id}/pruefen`, body);
    z.ergebnis = r.punkte;
    if (r.ok) z.aufgabe.geloest = true;
    zeichneLinks();
    $('meldung').textContent = r.ok ? (r.xp ? `Готово! +${r.xp} XP` : 'Готово!') : (r.notiz ?? 'Пока не всё. Посмотри, какие пункты ещё не выполнены.');
    if (r.xp) kopf();
  } catch (e) {
    knopf.disabled = false;
    meldung.textContent = e.message;
  }
}

function zeichneLinks() {
  const alt = document.querySelector('.sb-links');
  const neu = linkeSeite();
  if (alt) alt.replaceWith(neu); else inhalt.prepend(neu);
}

// ---------- Rechts: Terminal ----------
function terminalRahmen(name, onReset) {
  const reset = el('button', { type: 'button' }, 'Сбросить');
  reset.addEventListener('click', onReset);
  const flaeche = el('div', { class: 'sb-terminal', id: 'term' });
  return { box: el('section', { class: 'sb-rechts' }, el('div', { class: 'sb-rechts-kopf' }, el('span', {}, `sandbox · ${name}`), reset), flaeche), flaeche };
}

async function verbindeTerminal(flaeche) {
  if (z.ws) { z.ws.onclose = null; z.ws.onmessage = null; z.ws.close(); }
  z.term?.dispose();
  const st = await api('/api/sandbox/status').catch(() => null);
  if (!st?.terminal) { z.fit = null; z.term = null; flaeche.replaceChildren(el('div', { class: 'sb-leer' }, 'Терминал пока не установлен.')); return; }
  const ok = await script('/vendor/xterm/lib/xterm.js') && await script('/vendor/xterm-fit/lib/addon-fit.js');
  if (!ok || !window.Terminal) { z.fit = null; z.term = null; flaeche.replaceChildren(el('div', { class: 'sb-leer' }, 'Терминал пока не установлен.')); return; }
  const term = new window.Terminal({ fontFamily: "'JetBrains Mono', ui-monospace, monospace", fontSize: 13, cursorBlink: true, theme: { background: '#0b0f14', foreground: '#d6deeb' } });
  const fit = window.FitAddon ? new window.FitAddon.FitAddon() : null;
  if (fit) term.loadAddon(fit);
  flaeche.replaceChildren();
  term.open(flaeche);
  fit?.fit();
  z.term = term;
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/terminal/${encodeURIComponent(z.containerId)}`);
  ws.binaryType = 'arraybuffer';
  z.ws = ws;
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const groesse = () => { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'resize', cols: term.cols, rows: term.rows })); };
  ws.onopen = () => { fit?.fit(); groesse(); term.focus(); };
  ws.onmessage = (e) => term.write(typeof e.data === 'string' ? e.data : dec.decode(e.data));
  ws.onclose = () => term.write('\r\n[соединение закрыто]\r\n');
  term.onData((d) => { if (ws.readyState === 1) ws.send(enc.encode(d)); });
  term.onResize(groesse);
  z.fit = fit;
}

async function zuruecksetzen(flaeche) {
  try {
    const r = await postJson(`/api/sandbox/${z.aufgabe.id}/zuruecksetzen`);
    z.containerId = r.containerId;
    z.ergebnis = null;
    zeichneLinks();
    await verbindeTerminal(flaeche);
  } catch (e) { $('meldung').textContent = e.message; }
}

// ---------- Rechts: Mermaid ----------
async function mermaidSeite() {
  const feld = el('textarea', { id: 'mm-text', spellcheck: 'false', 'aria-label': 'Текст диаграммы Mermaid' });
  feld.value = z.aufgabe.startText || 'flowchart LR\n  A[Начало] --> B[Конец]';
  const vorschau = el('div', { class: 'vorschau', 'aria-live': 'polite' });
  let zaehler = 0;
  let timer = null;
  const zeichne = async () => {
    const mm = await ladeMermaid();
    if (!mm) { vorschau.replaceChildren(el('pre', {}, feld.value)); return; }
    const nacht = document.documentElement.dataset.thema === 'nacht';
    mm.initialize({ startOnLoad: false, securityLevel: 'strict', theme: nacht ? 'dark' : 'default' });
    try {
      const { svg } = await mm.render(`sb-mm-${++zaehler}`, feld.value);
      const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
      if (doc.querySelector('parsererror')) throw new Error('svg');
      vorschau.replaceChildren(document.importNode(doc.documentElement, true));
    } catch { vorschau.replaceChildren(el('pre', {}, feld.value)); }
  };
  feld.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(zeichne, 400); });
  zeichne();
  return el('section', { class: 'sb-mm' }, feld, vorschau);
}

// ---------- Start ----------
async function start() {
  const s = await kopf();
  const lektionId = new URLSearchParams(location.search).get('lektion') ?? s?.aktuell?.lektionId;
  if (!lektionId) { inhalt.replaceChildren(el('p', { class: 'klein' }, 'Выбери урок на странице «Мой путь», чтобы получить задание.')); return; }
  try {
    const r = await postJson('/api/sandbox/aufgabe', { lektionId });
    z.aufgabe = r.aufgabe;
    z.containerId = r.containerId;
  } catch (e) {
    inhalt.replaceChildren(el('p', { class: 'fehler' }, e.status === 503 ? `${e.message}. Попроси установить её (см. deploy/INSTALL.md).` : e.message));
    return;
  }
  inhalt.replaceChildren(linkeSeite());
  if (z.aufgabe.mermaid) { inhalt.append(await mermaidSeite()); return; }
  const name = z.aufgabe.umgebung ?? 'sandbox';
  const { box, flaeche } = terminalRahmen(name, () => zuruecksetzen(flaeche));
  inhalt.append(box);
  await verbindeTerminal(flaeche);
}

start().catch(() => inhalt.replaceChildren(el('p', { class: 'fehler' }, 'Не удалось загрузить задание. Обнови страницу.')));
