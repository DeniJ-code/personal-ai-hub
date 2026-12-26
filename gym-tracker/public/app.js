import { DAYS } from './seed.js';
import { emptyState, normalize, merge, same, addVideos } from './shared.js';

/* ---------- Speicher: lokaler Cache + Abgleich mit dem Server ---------- */
const KEY = 'training.v1';
const clone = (o) => JSON.parse(JSON.stringify(o));
let videosNeu = false;
function loadCache() {
  try { const n = normalize(JSON.parse(localStorage.getItem(KEY))); if (n) { videosNeu = addVideos(n); return n; } } catch (e) {}
  return emptyState();
}
let S = loadCache();
const ui = { confirmFinish: false, armed: null, open: null };
let ver = 0, syncedVer = 0, syncing = false, failed = false, retryTimer = null, pushTimer = null, pendingRender = false;
if (videosNeu) ver = 1; // nachgetragene Videos beim ersten Abgleich an den Server senden

/* kind: 's' = Sitzung geändert, 'p' = Plan eines Tages geändert (day), sonst nur Verlauf */
function save(kind, day) {
  const now = Date.now();
  if (kind === 's') S.sessionTs = now;
  if (kind === 'p' && day) S.planTs[day] = now;
  ver++;
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {}
  clearTimeout(pushTimer); pushTimer = setTimeout(push, 700);
  showSync();
}
function adopt(remote) {
  const merged = merge(S, normalize(remote) || emptyState());
  if (same(merged, S)) return false;
  S = merged;
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {}
  const a = document.activeElement;
  if (a && /^(INPUT|TEXTAREA)$/.test(a.tagName)) pendingRender = true; else render();
  return true;
}
async function push() {
  if (syncing) return;
  syncing = true;
  const v = ver;
  try {
    const r = await fetch('/api/state', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(S) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    adopt(await r.json());
    syncedVer = v; failed = false;
  } catch (e) {
    failed = true;
    clearTimeout(retryTimer); retryTimer = setTimeout(push, 15000);
  } finally {
    syncing = false;
    showSync();
    if (!failed && ver !== syncedVer) { clearTimeout(pushTimer); pushTimer = setTimeout(push, 300); }
  }
}
async function pull() {
  if (ver !== syncedVer) return push();
  try {
    const r = await fetch('/api/state', { cache: 'no-store' });
    if (r.ok) { adopt(await r.json()); failed = false; } else failed = true;
  } catch (e) { failed = true; }
  showSync();
}
function showSync() {
  let el = document.getElementById('sync');
  if (!el) { el = document.createElement('div'); el.id = 'sync'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  const dirty = ver !== syncedVer;
  el.hidden = !(failed && dirty) && !failed;
  el.textContent = failed ? (dirty ? 'Offline – Änderungen werden später gesendet' : 'Offline') : '';
}
window.addEventListener('online', () => { if (ver !== syncedVer) push(); else pull(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) pull(); });
document.addEventListener('focusout', () => { if (pendingRender) { pendingRender = false; setTimeout(() => { const a = document.activeElement; if (!(a && /^(INPUT|TEXTAREA)$/.test(a.tagName))) render(); }, 0); } });
setInterval(() => { if (!document.hidden && ver === syncedVer) pull(); }, 30000);

/* ---------- Helfer ---------- */
const $app = document.getElementById('app');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const fmtT = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return Math.floor(s / 60) + ':' + pad(s % 60); };
const fmtDate = (ts) => { const d = new Date(ts); return pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '.'; };
const fmtDur = (ms) => { const m = Math.round(ms / 60000); return m >= 60 ? Math.floor(m / 60) + ' Std ' + pad(m % 60) + ' Min' : m + ' Min'; };
const num = (v) => { const x = parseFloat(String(v).replace(',', '.')); return isNaN(x) ? 0 : x; };
const fmtKg = (x) => (Math.round(x * 10) / 10).toLocaleString('de-DE', { maximumFractionDigits: 1 });
const dayOf = (id) => DAYS.find((d) => d.id === id);
const ytId = (u) => { const m = String(u).match(/(?:youtu\.be\/|[?&]v=|embed\/|shorts\/)([\w-]{11})/); return m ? m[1] : ''; };
const ICON = {
  chev: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>',
  back: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  ok: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12.5l5 5L20 6.5"/></svg>',
  play: '<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>',
  fwd: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>',
  up: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>',
  down: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
  skip: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 6l7 6-7 6M14 6v12"/></svg>',
  trash: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>'
};

function parseReps(s, n) {
  const parts = String(s).split('.').map((x) => x.trim()).filter(Boolean).map((x) => x.replace('/', '–'));
  const out = [];
  for (let i = 0; i < n; i++) out.push(parts.length <= 1 ? (parts[0] || '') : (parts[i] !== undefined ? parts[i] : parts[parts.length - 1]));
  return out;
}
function repsHtml(e){return '<span class="reps">'+e.sets+' × '+esc(repsLabel(e))+'</span>';}
function repsLabel(e){const p=parseReps(e.reps,e.sets);return p.every((x)=>x===p[0])?p[0]:p.join(' · ');}
const firstInt = (s) => { const m = String(s).match(/\d+/); return m ? m[0] : ''; };
const exOf = (dayId, id) => (S.plan[dayId] || []).find((e) => e.id === id);

/* Letzte Werte: zuletzt abgeschlossene Einheit, sonst Startwerte aus dem alten Plan */
function history(dayId) { return S.history.filter((h) => h.dayId === dayId).sort((a, b) => b.end - a.end); }
function lastSets(dayId, e) {
  for (const h of history(dayId)) {
    const r = h.ex[e.id];
    if (r && r.sets.length) return { date: h.end, sets: r.sets.map((x) => [num(x.kg), num(x.reps)]) };
  }
  if (e.last) return { date: null, sets: e.last };
  return null;
}
function points(dayId, e) {
  const pts = [];
  if (e.last) pts.push({ t: null, v: Math.max(...e.last.map((x) => x[0])) });
  history(dayId).slice().reverse().forEach((h) => {
    const r = h.ex[e.id];
    if (r && r.sets.length) pts.push({ t: h.end, v: Math.max(...r.sets.map((x) => num(x.kg))) });
  });
  return pts;
}

/* ---------- Training (Sitzung) ---------- */
function ensureSession(dayId) {
  if (!S.session || S.session.dayId !== dayId) {
    if (S.session && S.session.dayId !== dayId) return false;
    S.session = { dayId, start: Date.now(), ex: {}, rest: null };
  }
  return true;
}
function getSets(dayId, e) {
  const s = S.session && S.session.dayId === dayId ? S.session : null;
  if (s && s.ex[e.id]) return s.ex[e.id];
  const last = lastSets(dayId, e);
  const target = parseReps(e.reps, e.sets);
  const arr = [];
  for (let i = 0; i < e.sets; i++) {
    const l = last ? (last.sets[i] || last.sets[last.sets.length - 1]) : null;
    arr.push({ kg: l ? String(l[0]).replace('.', ',') : '', reps: l ? String(l[1]) : firstInt(target[i]), done: false, pause: null, touched: false });
  }
  if (s) s.ex[e.id] = arr;
  return arr;
}
function closeRest() {
  const s = S.session;
  if (!s || !s.rest) return;
  const r = s.rest;
  const set = s.ex[r.exId] && s.ex[r.exId][r.i];
  if (set) set.pause = Date.now() - r.since;
  s.rest = null;
}
function exDone(dayId, e) {
  const s = S.session && S.session.dayId === dayId ? S.session : null;
  return !!(s && s.ex[e.id] && s.ex[e.id].length && s.ex[e.id].every((x) => x.done || x.skip));
}
/* Wie viele Sätze einer Übung in der laufenden Sitzung ausgelassen sind */
function skipCount(dayId, e) {
  const s = S.session && S.session.dayId === dayId ? S.session : null;
  return s && s.ex[e.id] ? s.ex[e.id].filter((x) => x.skip).length : 0;
}
const satzWort = (n) => n === 1 ? '1 Satz' : n + ' Sätze';
function volume(sets) { return sets.reduce((a, x) => a + (x.done === false ? 0 : num(x.kg) * num(x.reps)), 0); }
function nextDay() {
  const h = S.history.slice().sort((a, b) => b.end - a.end)[0];
  if (!h) return DAYS[0];
  const i = DAYS.findIndex((d) => d.id === h.dayId);
  return DAYS[(i + 1) % DAYS.length];
}

/* ---------- Ansichten ---------- */
function top(title, sub, backHref) {
  return '<div class="top">' + (backHref ? '<a class="back" href="' + backHref + '" aria-label="Zurück">' + ICON.back + '</a>' : '') +
    '<div class="grow"><h1 id="h1" tabindex="-1">' + esc(title) + '</h1>' + (sub ? '<div class="sub">' + sub + '</div>' : '') + '</div></div>';
}

function viewHome() {
  const nd = nextDay();
  const s = S.session;
  let html = '<div class="stack"><h1 class="title-xl" id="h1" tabindex="-1">Training</h1><div class="muted">Als Nächstes: ' + esc(nd.name) + '</div></div>';
  if (s) {
    html += '<a class="banner" href="#/tag/' + s.dayId + '"><div><b>Training läuft · ' + esc(dayOf(s.dayId).name) + '</b><div class="small muted"><span data-wstart="' + s.start + '">' + fmtDur(Date.now() - s.start) + '</span> bisher</div></div><span style="color:var(--accent)">' + ICON.chev + '</span></a>';
  }
  html += '<div class="grid2">';
  DAYS.forEach((d) => {
    const h = history(d.id)[0];
    const last = h ? h.end : null;
    const n = (S.plan[d.id] || []).length;
    html += '<a class="card daycard' + (d.id === nd.id ? ' hl' : '') + '" href="#/tag/' + d.id + '"><div class="stack" style="gap:4px"><div class="name">' + esc(d.name) +
      '</div><div class="small muted">' + n + ' Übungen' + (last ? ' · zuletzt ' + fmtDate(last) : '') + '</div></div><span class="muted">' + ICON.chev + '</span></a>';
  });
  html += '</div><div class="grid2"><a class="btn" href="#/verlauf">Verlauf</a><a class="btn" href="#/plan/' + nd.id + '">Plan bearbeiten</a></div>';
  return html;
}

function viewDay(dayId) {
  const d = dayOf(dayId);
  if (!d) return viewHome();
  const list = S.plan[dayId] || [];
  const s = S.session && S.session.dayId === dayId ? S.session : null;
  const done = list.filter((e) => exDone(dayId, e)).length;
  let html = top(d.name, done + ' von ' + list.length + ' Übungen', '#/');
  html += '<div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="' + list.length + '" aria-valuenow="' + done + '"><i style="width:' + (list.length ? Math.round(done / list.length * 100) : 0) + '%"></i></div>';
  html += '<div class="stack">';
  list.forEach((e, i) => {
    const ok = exDone(dayId, e);
    const sk = skipCount(dayId, e);
    const all = sk && sk === e.sets && sk === (s.ex[e.id] || []).length;
    const info = all ? 'Übersprungen' : repsHtml(e) + (sk ? ' · ' + satzWort(sk) + ' ausgelassen' : '');
    const icon = all ? '<span class="muted">' + ICON.skip + '</span>' : ok ? '<span style="color:var(--accent)">' + ICON.ok + '</span>' : '<span class="muted">' + ICON.chev + '</span>';
    html += '<a class="row' + (all ? ' skipped' : '') + '" href="#/ex/' + dayId + '/' + e.id + '"><div class="grow"><div class="name">' + esc(e.name) + '</div><div class="small muted">' +
      info + '</div></div>' + icon + '</a>';
  });
  html += '</div>';
  if (S.session && S.session.dayId !== dayId) {
    html += '<div class="card small muted">Es läuft noch ein anderes Training (' + esc(dayOf(S.session.dayId).name) + '). Beende es zuerst.</div>';
  } else if (!s) {
    html += '<button class="btn primary" data-a="start" data-day="' + dayId + '">Training starten</button>';
  } else if (ui.confirmFinish) {
    const vol = Object.values(s.ex).reduce((a, sets) => a + volume(sets), 0);
    const cnt = Object.values(s.ex).reduce((a, sets) => a + sets.filter((x) => x.done).length, 0);
    const skc = Object.values(s.ex).reduce((a, sets) => a + sets.filter((x) => x.skip).length, 0);
    html += '<div class="card hl stack"><h2 class="sec">Training beenden?</h2><div class="muted">Dauer ' + fmtDur(Date.now() - s.start) + ' · ' + cnt + ' Sätze' + (skc ? ' (' + skc + ' ausgelassen)' : '') + ' · ' + fmtKg(vol) + ' kg Volumen</div>' +
      '<button class="btn primary" data-a="finish" data-day="' + dayId + '">Ja, beenden</button><button class="btn" data-a="cancel-finish">Weiter trainieren</button></div>';
  } else {
    html += '<div class="muted small">Dauer: <span data-wstart="' + s.start + '">' + fmtDur(Date.now() - s.start) + '</span></div><button class="btn primary" data-a="ask-finish">Training beenden</button>';
  }
  return html;
}

function chartSvg(pts) {
  if (pts.length < 2) return '';
  const W = 320, H = 130, L = 12, R = 12, T = 22, B = 14;
  const vs = pts.map((p) => p.v);
  let lo = Math.min(...vs), hi = Math.max(...vs);
  if (hi === lo) { hi += 1; lo -= 1; }
  const x = (i) => L + (W - L - R) * (i / (pts.length - 1));
  const y = (v) => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
  const line = pts.map((p, i) => x(i).toFixed(1) + ',' + y(p.v).toFixed(1)).join(' ');
  const dots = pts.map((p, i) => '<circle cx="' + x(i).toFixed(1) + '" cy="' + y(p.v).toFixed(1) + '" r="4" fill="#7ddc9b"/>').join('');
  const lastP = pts[pts.length - 1];
  return '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Höchstes Gewicht pro Einheit, zuletzt ' + fmtKg(lastP.v) + ' kg">' +
    '<line x1="' + L + '" y1="' + (H - B) + '" x2="' + (W - R) + '" y2="' + (H - B) + '" stroke="#2a303a"/>' +
    '<polyline points="' + line + '" fill="none" stroke="#7ddc9b" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>' + dots +
    '<text x="' + (W - R) + '" y="12" text-anchor="end" font-size="12" fill="#eef1f5" font-family="Inter,sans-serif">' + fmtKg(lastP.v) + ' kg</text></svg>' +
    '<div class="small muted" style="display:flex;justify-content:space-between;padding-top:6px"><span>' + (pts[0].t ? fmtDate(pts[0].t) : 'Start') + '</span><span>' + fmtDate(lastP.t) + '</span></div>';
}

function viewEx(dayId, exId) {
  const d = dayOf(dayId), list = S.plan[dayId] || [];
  const idx = list.findIndex((e) => e.id === exId);
  if (!d || idx < 0) return viewHome();
  const e = list[idx];
  const sets = getSets(dayId, e);
  const target = parseReps(e.reps, e.sets);
  const last = lastSets(dayId, e);
  const s = S.session && S.session.dayId === dayId ? S.session : null;
  const rest = s && s.rest;

  let rows = '';
  sets.forEach((x, i) => {
    const isRest = rest && rest.exId === e.id && rest.i === i;
    let pauseCell = '';
    if (isRest) pauseCell = '<span data-since="' + rest.since + '" style="color:var(--accent);font-weight:600">' + fmtT(Date.now() - rest.since) + '</span>';
    else if (x.pause != null) pauseCell = fmtT(x.pause);
    let delta = '';
    if (x.done && last) {
      const l = last.sets[i] || last.sets[last.sets.length - 1];
      const dk = num(x.kg) - l[0];
      if (dk > 0) delta = '<div class="delta">+' + fmtKg(dk) + ' kg</div>';
      else if (dk === 0 && num(x.reps) > l[1]) delta = '<div class="delta">+' + (num(x.reps) - l[1]) + ' Wdh.</div>';
    }
    if (x.skip) {
      rows += '<div class="setrow skip"><div class="n">' + (i + 1) + '</div><div class="skiptxt">Ausgelassen</div>' +
        '<button class="check" aria-label="Satz ' + (i + 1) + ' doch abhaken" data-a="toggle" data-ex="' + e.id + '" data-i="' + i + '">' + ICON.ok + '</button></div>';
      return;
    }
    rows += '<div class="setrow' + (x.done ? ' done' : (x.touched ? '' : ' pre')) + '"><div class="n">' + (i + 1) + '</div>' +
      '<label class="f" style="gap:0"><span class="sr" style="position:absolute;left:-9999px">Gewicht Satz ' + (i + 1) + '</span><input inputmode="decimal" autocomplete="off" data-f="kg" data-ex="' + e.id + '" data-i="' + i + '" value="' + esc(x.kg) + '" placeholder="kg"></label>' +
      '<label class="f" style="gap:0"><span class="sr" style="position:absolute;left:-9999px">Wiederholungen Satz ' + (i + 1) + '</span><input inputmode="numeric" autocomplete="off" data-f="reps" data-ex="' + e.id + '" data-i="' + i + '" value="' + esc(x.reps) + '" placeholder="Wdh."></label>' +
      '<div class="pause">' + pauseCell + delta + '</div>' +
      '<button class="check" aria-pressed="' + (x.done ? 'true' : 'false') + '" aria-label="Satz ' + (i + 1) + ' ' + (x.done ? 'zurücknehmen' : 'abhaken') + '" data-a="toggle" data-ex="' + e.id + '" data-i="' + i + '">' + ICON.ok + '</button></div>';
  });

  const nDone = sets.filter((x) => x.done).length, nSkip = sets.filter((x) => x.skip).length, nOpen = sets.length - nDone - nSkip;
  const otherRun = S.session && S.session.dayId !== dayId;
  let skipBtn = '';
  if (otherRun) skipBtn = '';
  else if (nSkip) skipBtn = '<button class="btn ghost" data-a="unskip" data-ex="' + e.id + '">Auslassen rückgängig</button>';
  else if (nOpen && !nDone) skipBtn = '<button class="btn ghost" data-a="skip" data-ex="' + e.id + '">' + ICON.skip + '<span>Übung überspringen</span></button>';
  else if (nOpen) skipBtn = '<button class="btn ghost" data-a="skip" data-ex="' + e.id + '">' + ICON.skip + '<span>' + (nOpen === 1 ? 'Letzten Satz auslassen' : 'Restliche ' + nOpen + ' Sätze auslassen') + '</span></button>';
  const lastLine = last ? (last.date ? 'Letztes Mal (' + fmtDate(last.date) + '): ' : 'Startwerte: ') + last.sets.map((x) => fmtKg(x[0]) + '×' + x[1]).join(' · ') : 'Noch keine Werte – trage heute dein erstes Gewicht ein.';
  const pts = points(dayId, e);
  const chart = pts.length >= 2 ? '<div class="chart">' + chartSvg(pts) + '</div>' : '<div class="card small muted">' + (pts.length ? 'Ab der zweiten Einheit siehst du hier den Verlauf.' : 'Noch keine Daten. Nach der ersten Einheit erscheint hier der Verlauf.') + '</div>';

  const vid = ytId(e.video);
  const video = vid
    ? '<div class="video"><button class="btn primary" data-a="video" data-id="' + vid + '">' + ICON.play + ' Video abspielen</button><a class="small" style="color:var(--accent)" href="' + esc(e.video) + '" target="_blank" rel="noopener noreferrer">Auf YouTube öffnen</a></div>'
    : '<div class="video"><div class="play">' + ICON.play + '</div><div class="small muted">Noch kein Video hinterlegt – im Plan einen YouTube-Link eintragen.</div></div>';

  let html = top(e.name, esc(d.name) + ' · Übung ' + (idx + 1) + ' von ' + list.length, '#/tag/' + dayId);
  html += '<div class="two"><div class="col">' + '<div class="o1">' + video + '</div>' +
    '<div class="chips o2"><span class="chip">' + repsHtml(e) + ' <span class="muted">Wdh.</span></span><span class="chip muted">Pause ~' + e.pause + ' s</span></div>' +
    '<div class="stack o5" style="gap:var(--s2)"><label class="f" for="note">Notiz (z. B. Geräteeinstellung)</label><textarea class="field" id="note" data-f="note" data-ex="' + e.id + '">' + esc(e.note) + '</textarea></div></div>' +
    '<div class="col"><div class="stack o3" style="gap:var(--s2)"><div class="small muted">' + esc(lastLine) + '</div><div class="sets"><div class="sethead"><div>Satz</div><div>kg</div><div>Wdh.</div><div>Pause</div><div></div></div>' + rows + '</div>' + skipBtn + '</div>' +
    '<div class="stack o4" style="gap:var(--s2)"><h2 class="sec">Fortschritt · höchstes Gewicht pro Einheit</h2>' + chart + '</div></div></div>';
  const prev = list[idx - 1], next = list[idx + 1];
  html += '<div class="grid2">' + (prev ? '<a class="btn" href="#/ex/' + dayId + '/' + prev.id + '">' + ICON.back + '<span>' + esc(prev.name) + '</span></a>' : '<span></span>') +
    (next ? '<a class="btn" href="#/ex/' + dayId + '/' + next.id + '"><span>' + esc(next.name) + '</span>' + ICON.fwd + '</a>' : '<a class="btn primary" href="#/tag/' + dayId + '">Zur Tagesübersicht</a>') + '</div>';
  if (rest) {
    const re = exOf(S.session.dayId, rest.exId);
    html += '<div class="rest" role="group" aria-label="Pause"><div class="time" data-since="' + rest.since + '">' + fmtT(Date.now() - rest.since) + '</div><div class="info"><b>Pause</b><span class="small muted">nach Satz ' + (rest.i + 1) + (re ? ' · ' + esc(re.name) : '') + ' · Ziel ~' + (re ? re.pause : 90) + ' s</span></div><button class="btn primary" data-a="next">Nächster Satz</button></div>';
  }
  return html;
}

const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const fmtDay = (ts) => WD[new Date(ts).getDay()] + ' ' + fmtDate(ts);
const fmtClock = (ts) => { const d = new Date(ts); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
const histVol = (h) => Object.values(h.ex).reduce((a, r) => a + volume(r.sets), 0);
const histSets = (h) => Object.values(h.ex).reduce((a, r) => a + r.sets.length, 0);
const histSkip = (h) => Object.values(h.ex).reduce((a, r) => a + (r.skipped || 0), 0);

function viewHistory() {
  const list = S.history.slice().sort((a, b) => b.end - a.end);
  let html = top('Verlauf', list.length === 1 ? '1 Training' : list.length + ' Trainings', '#/');
  if (!list.length) return html + '<div class="card muted">Noch keine Trainings. Nach „Training beenden“ erscheinen sie hier.</div>';
  html += '<div class="stack">';
  list.forEach((h) => {
    const d = dayOf(h.dayId);
    html += '<a class="row" href="#/verlauf/' + esc(h.id) + '"><div class="grow"><div class="name">' + esc(d ? d.name : h.dayId) + '</div><div class="small muted">' +
      fmtDay(h.end) + ' · ' + fmtDur(h.end - h.start) + ' · ' + histSets(h) + ' Sätze' + (histSkip(h) ? ' (' + histSkip(h) + ' ausgelassen)' : '') + ' · ' + fmtKg(Math.round(histVol(h))) + ' kg</div></div><span class="muted">' + ICON.chev + '</span></a>';
  });
  return html + '</div>';
}

function viewHistDetail(hid) {
  const h = S.history.find((x) => String(x.id) === String(hid));
  if (!h) return viewHistory();
  const d = dayOf(h.dayId);
  let html = top(d ? d.name : h.dayId, fmtDay(h.end) + ' · ' + fmtClock(h.start) + '–' + fmtClock(h.end), '#/verlauf');
  html += '<div class="stats"><div class="stat"><span class="small muted">Dauer</span><b>' + fmtDur(h.end - h.start) + '</b></div><div class="stat"><span class="small muted">Sätze</span><b>' + histSets(h) +
    '</b></div><div class="stat"><span class="small muted">Volumen</span><b>' + fmtKg(Math.round(histVol(h))) + ' kg</b></div></div>';
  const order = (S.plan[h.dayId] || []).map((e) => e.id).filter((id) => h.ex[id]);
  Object.keys(h.ex).forEach((id) => { if (!order.includes(id)) order.push(id); });
  html += '<div class="stack">';
  order.forEach((id) => {
    const r = h.ex[id];
    html += '<div class="card stack" style="gap:var(--s2)"><div class="name" style="font-weight:600">' + esc(r.name) + '</div>' +
      r.sets.map((x, i) => '<div class="hset"><span class="muted">Satz ' + (i + 1) + '</span><b>' + fmtKg(num(x.kg)) + ' kg × ' + esc(x.reps) + '</b><span class="muted">' + (x.pause != null ? 'Pause ' + fmtT(x.pause) : '') + '</span></div>').join('') +
      (r.skipped ? '<div class="small muted">' + (r.sets.length ? satzWort(r.skipped) + ' ausgelassen' : 'Übung übersprungen') + '</div>' : '') + '</div>';
  });
  html += '</div><button class="btn danger" data-a="hdel" data-id="' + esc(h.id) + '">' + (ui.armed === 'h' + h.id ? 'Wirklich löschen?' : 'Training löschen') + '</button>';
  return html;
}

function viewDone(hid) {
  const h = S.history.find((x) => String(x.id) === String(hid));
  if (!h) return viewHome();
  const prev = history(h.dayId).filter((x) => x.end < h.end)[0];
  const ids = Object.keys(h.ex).filter((id) => h.ex[id].sets.length); // übersprungene Übungen zählen nicht zum Vergleich
  const vol = ids.reduce((a, id) => a + volume(h.ex[id].sets), 0);
  let prevVol = 0;
  if (prev) prevVol = ids.reduce((a, id) => a + (prev.ex[id] ? volume(prev.ex[id].sets) : 0), 0);
  else prevVol = ids.reduce((a, id) => { const e = exOf(h.dayId, id); return a + (e && e.last ? e.last.reduce((b, x) => b + x[0] * x[1], 0) : 0); }, 0);
  const dv = prevVol ? Math.round((vol - prevVol) / prevVol * 100) : null;
  const cnt = Object.values(h.ex).reduce((a, r) => a + r.sets.length, 0);
  let html = top('Gut gemacht!', esc(dayOf(h.dayId).name) + ' · ' + fmtDate(h.end), null);
  html += '<div class="stats"><div class="stat"><span class="small muted">Dauer</span><b>' + fmtDur(h.end - h.start) + '</b></div><div class="stat"><span class="small muted">Sätze</span><b>' + cnt + '</b></div><div class="stat"><span class="small muted">Volumen</span><b>' + fmtKg(Math.round(vol)) + ' kg</b>' +
    (dv !== null ? '<span class="delta" style="' + (dv < 0 ? 'color:var(--muted)' : '') + '">' + (dv >= 0 ? '+' : '') + dv + ' % zum letzten Mal</span>' : '') + '</div></div>';
  html += '<h2 class="sec">Verglichen mit dem letzten Mal</h2><div class="stack">';
  (S.plan[h.dayId] || []).forEach((e) => {
    const r = h.ex[e.id];
    if (!r) return;
    if (!r.sets.length) { html += '<div class="row skipped"><div class="grow"><div class="name">' + esc(e.name) + '</div><div class="small muted">Übersprungen</div></div><span class="muted">' + ICON.skip + '</span></div>'; return; }
    const top1 = Math.max(...r.sets.map((x) => num(x.kg)));
    let before = null;
    if (prev && prev.ex[e.id] && prev.ex[e.id].sets.length) before = Math.max(...prev.ex[e.id].sets.map((x) => num(x.kg)));
    else if (!prev && e.last) before = Math.max(...e.last.map((x) => x[0]));
    let tag = '<span class="muted small">neu</span>';
    if (before !== null) { const dk = top1 - before; tag = dk > 0 ? '<span class="delta">+' + fmtKg(dk) + ' kg</span>' : dk < 0 ? '<span class="small muted">' + fmtKg(dk) + ' kg</span>' : '<span class="small muted">gleich</span>'; }
    html += '<div class="row"><div class="grow"><div class="name">' + esc(e.name) + '</div><div class="small muted">Höchstes Gewicht: ' + fmtKg(top1) + ' kg</div></div>' + tag + '</div>';
  });
  html += '</div><a class="btn primary" href="#/">Fertig</a>';
  return html;
}

function viewPlan(dayId) {
  const d = dayOf(dayId) || DAYS[0];
  dayId = d.id;
  const list = S.plan[dayId];
  let html = top('Plan bearbeiten', 'Änderungen werden automatisch gespeichert', '#/');
  html += '<div class="tabs" role="tablist">' + DAYS.map((x) => '<a class="tab' + (x.id === dayId ? ' on' : '') + '" href="#/plan/' + x.id + '">' + esc(x.name) + '</a>').join('') + '</div><div class="stack">';
  list.forEach((e, i) => {
    html += '<details class="ex" data-id="' + e.id + '"' + (ui.open === e.id ? ' open' : '') + '><summary><div class="grow" style="flex-grow:1;min-width:0"><div class="name" style="font-weight:600">' + esc(e.name) + '</div><div class="small muted">' + e.sets + ' × ' + esc(repsLabel(e)) + ' · ' + e.pause + ' s</div></div><span class="muted">' + ICON.down + '</span></summary><div class="body">' +
      '<label class="f">Name<input class="field" data-p="name" data-ex="' + e.id + '" value="' + esc(e.name) + '"></label>' +
      '<div class="fgrid"><label class="f">Sätze<input class="field" inputmode="numeric" data-p="sets" data-ex="' + e.id + '" value="' + e.sets + '"></label>' +
      '<label class="f">Wiederholungen<input class="field" data-p="reps" data-ex="' + e.id + '" value="' + esc(e.reps) + '"></label>' +
      '<label class="f">Pause (s)<input class="field" inputmode="numeric" data-p="pause" data-ex="' + e.id + '" value="' + e.pause + '"></label>' +
      '<label class="f wide">Video-Link<input class="field" data-p="video" data-ex="' + e.id + '" placeholder="https://www.youtube.com/watch?v=…" value="' + esc(e.video) + '"></label></div>' +
      '<div class="small muted">Wiederholungen: „12.10.8.6“ = pro Satz, „12/15“ = Bereich.</div>' +
      '<div class="tools"><button class="icon-btn" aria-label="Nach oben" data-a="mv" data-d="-1" data-ex="' + e.id + '"' + (i === 0 ? ' disabled style="opacity:.3"' : '') + '>' + ICON.up + '</button><button class="icon-btn" aria-label="Nach unten" data-a="mv" data-d="1" data-ex="' + e.id + '"' + (i === list.length - 1 ? ' disabled style="opacity:.3"' : '') + '>' + ICON.down + '</button>' +
      '<button class="btn small danger" data-a="del" data-ex="' + e.id + '">' + (ui.armed === e.id ? 'Wirklich löschen?' : 'Löschen') + '</button></div></div></details>';
  });
  html += '</div><button class="btn dashed" data-a="add" data-day="' + dayId + '">+ Übung hinzufügen</button>';
  return html;
}

/* ---------- Router ---------- */
function render() {
  const h = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  let html;
  if (!h.length) html = viewHome();
  else if (h[0] === 'tag') html = viewDay(h[1]);
  else if (h[0] === 'ex') html = viewEx(h[1], h[2]);
  else if (h[0] === 'fertig') html = viewDone(h[1]);
  else if (h[0] === 'plan') html = viewPlan(h[1]);
  else if (h[0] === 'verlauf') html = h[1] ? viewHistDetail(h[1]) : viewHistory();
  else html = viewHome();
  $app.innerHTML = html;
}
let lastRoute = null;
function route() {
  ui.confirmFinish = false; ui.armed = null;
  render();
  if (lastRoute !== location.hash) { window.scrollTo(0, 0); const h1 = document.getElementById('h1'); if (h1) h1.focus({ preventScroll: true }); }
  lastRoute = location.hash;
}
window.addEventListener('hashchange', route);

/* ---------- Aktionen ---------- */
document.addEventListener('click', (ev) => {
  const t = ev.target.closest('[data-a]');
  if (!t) return;
  const a = t.dataset.a;
  if (a === 'start') { ensureSession(t.dataset.day); save('s'); render(); }
  else if (a === 'ask-finish') { ui.confirmFinish = true; render(); }
  else if (a === 'cancel-finish') { ui.confirmFinish = false; render(); }
  else if (a === 'finish') finish(t.dataset.day);
  else if (a === 'toggle') toggle(t.dataset.ex, +t.dataset.i);
  else if (a === 'next') { closeRest(); save('s'); render(); }
  else if (a === 'skip') skipRest(t.dataset.ex);
  else if (a === 'unskip') unskip(t.dataset.ex);
  else if (a === 'video') { const v = t.closest('.video'); v.innerHTML = '<iframe src="https://www.youtube-nocookie.com/embed/' + t.dataset.id + '?rel=0&playsinline=1&autoplay=1" title="Übungsvideo" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>'; }
  else if (a === 'add') {
    const e = { id: 'x' + Date.now().toString(36), name: 'Neue Übung', sets: 4, reps: '12', pause: 90, video: '', note: '', last: null };
    S.plan[t.dataset.day].push(e); ui.open = e.id; save('p', t.dataset.day); render();
  }
  else if (a === 'mv') {
    const day = curPlanDay(); const l = S.plan[day]; const i = l.findIndex((x) => x.id === t.dataset.ex); const j = i + +t.dataset.d;
    if (j >= 0 && j < l.length) { [l[i], l[j]] = [l[j], l[i]]; ui.open = t.dataset.ex; save('p', day); render(); }
  }
  else if (a === 'hdel') {
    const id = String(t.dataset.id);
    if (ui.armed === 'h' + id) {
      S.history = S.history.filter((x) => String(x.id) !== id);
      if (!S.deleted.includes(id)) S.deleted.push(id);
      ui.armed = null; save(); location.hash = '#/verlauf';
    } else { ui.armed = 'h' + id; render(); }
  }
  else if (a === 'del') {
    if (ui.armed === t.dataset.ex) { const day = curPlanDay(); S.plan[day] = S.plan[day].filter((x) => x.id !== t.dataset.ex); ui.armed = null; ui.open = null; save('p', day); render(); }
    else { ui.armed = t.dataset.ex; ui.open = t.dataset.ex; render(); }
  }
});
function curPlanDay() { const h = location.hash.replace(/^#\/?/, '').split('/'); return (dayOf(h[1]) || DAYS[0]).id; }

function toggle(exId, i) {
  const h = location.hash.replace(/^#\/?/, '').split('/');
  const dayId = h[1];
  if (!ensureSession(dayId)) { return; }
  const e = exOf(dayId, exId);
  const sets = getSets(dayId, e);
  const x = sets[i];
  if (x.done) {
    x.done = false; x.pause = null;
    if (S.session.rest && S.session.rest.exId === exId && S.session.rest.i === i) S.session.rest = null;
  } else {
    closeRest();
    x.done = true; x.skip = false;
    const lastSet = i === sets.length - 1;
    if (!lastSet) S.session.rest = { exId, i, since: Date.now() };
  }
  save('s'); render();
}

/* Alle offenen Sätze einer Übung als ausgelassen markieren, dann zur nächsten Übung */
function skipRest(exId) {
  const dayId = location.hash.replace(/^#\/?/, '').split('/')[1];
  if (!ensureSession(dayId)) return;
  const e = exOf(dayId, exId);
  if (!e) return;
  const s = S.session;
  // Eine laufende Pause dieser Übung gehört zu keinem nächsten Satz mehr
  if (s.rest && s.rest.exId === exId) s.rest = null; else closeRest();
  getSets(dayId, e).forEach((x) => { if (!x.done) x.skip = true; });
  save('s');
  const list = S.plan[dayId] || [];
  const nxt = list.slice(list.indexOf(e) + 1).find((x) => !exDone(dayId, x));
  location.hash = nxt ? '#/ex/' + dayId + '/' + nxt.id : '#/tag/' + dayId;
}
function unskip(exId) {
  const dayId = location.hash.replace(/^#\/?/, '').split('/')[1];
  const e = exOf(dayId, exId);
  if (!e || !S.session || S.session.dayId !== dayId) return;
  getSets(dayId, e).forEach((x) => { x.skip = false; });
  save('s'); render();
}

function finish(dayId) {
  const s = S.session;
  if (!s) return;
  closeRest();
  const exs = {};
  (S.plan[dayId] || []).forEach((e) => {
    const sets = (s.ex[e.id] || []).filter((x) => x.done).map((x) => ({ kg: x.kg, reps: x.reps, pause: x.pause }));
    const skipped = (s.ex[e.id] || []).filter((x) => x.skip && !x.done).length;
    if (sets.length || skipped) exs[e.id] = skipped ? { name: e.name, sets, skipped } : { name: e.name, sets };
  });
  const rec = { id: Date.now(), dayId, start: s.start, end: Date.now(), ex: exs };
  S.history.push(rec); S.session = null; ui.confirmFinish = false;
  save('s'); location.hash = '#/fertig/' + rec.id;
}

document.addEventListener('input', (ev) => {
  const t = ev.target;
  const h = location.hash.replace(/^#\/?/, '').split('/');
  if (t.dataset.f === 'kg' || t.dataset.f === 'reps') {
    const dayId = h[1];
    if (!ensureSession(dayId)) return;
    const e = exOf(dayId, t.dataset.ex);
    { const row = getSets(dayId, e)[+t.dataset.i]; row[t.dataset.f] = t.value; row.touched = true; t.closest('.setrow').classList.remove('pre'); save('s'); }
  } else if (t.dataset.f === 'note') {
    const e = exOf(h[1], t.dataset.ex); if (e) { e.note = t.value; save('p', h[1]); }
  } else if (t.dataset.p) {
    const e = exOf(curPlanDay(), t.dataset.ex); if (!e) return;
    const k = t.dataset.p;
    if (k === 'sets') { const n = Math.max(1, Math.min(12, parseInt(t.value, 10) || e.sets)); e.sets = n; }
    else if (k === 'pause') { e.pause = Math.max(0, parseInt(t.value, 10) || 0); }
    else e[k] = t.value;
    ui.open = e.id; save('p', curPlanDay());
    const sum = t.closest('details').querySelector('summary');
    sum.querySelector('.name').textContent = e.name;
    sum.querySelector('.small').textContent = e.sets + ' × ' + repsLabel(e) + ' · ' + e.pause + ' s';
  }
});

/* Lebende Zeitanzeigen ohne Neuzeichnen */
setInterval(() => {
  const now = Date.now();
  document.querySelectorAll('[data-since]').forEach((el) => { el.textContent = fmtT(now - +el.dataset.since); });
  document.querySelectorAll('[data-wstart]').forEach((el) => { el.textContent = fmtDur(now - +el.dataset.wstart); });
}, 500);

route();
pull();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
