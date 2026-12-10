// Startseite "Мой путь": holt /api/status und baut die Karten (nur textContent, kein innerHTML mit Daten).
import { initThema } from './thema.mjs';

const zahl = new Intl.NumberFormat('ru-RU');
const dezimal = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });

function el(tag, attrs = {}, ...kinder) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else e.setAttribute(k, v);
  }
  for (const k of kinder) e.append(k);
  return e;
}
const balken = (anteil, extra = '') => el('div', { class: 'balken', style: extra }, el('div', { style: `width:${Math.round(anteil * 100)}%` }));

// 1 день, 2 дня, 5 дней
function tage(n) {
  const m10 = n % 10, m100 = n % 100;
  const wort = m10 === 1 && m100 !== 11 ? 'день' : (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) ? 'дня' : 'дней';
  return `${n} ${wort} подряд`;
}
function lektionen(n) {
  const m10 = n % 10, m100 = n % 100;
  return m10 === 1 && m100 !== 11 ? 'урок' : (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) ? 'урока' : 'уроков';
}
function voprosy(n) {
  const m10 = n % 10, m100 = n % 100;
  return m10 === 1 && m100 !== 11 ? 'вопрос' : (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) ? 'вопроса' : 'вопросов';
}
const name = (id) => (id.length <= 3 ? id.toUpperCase() : id[0].toUpperCase() + id.slice(1));

function kopf(s) {
  document.getElementById('serie').textContent = tage(s.serie.tage);
  document.getElementById('rang').textContent = `${s.rang.name} · ${zahl.format(s.xp)} XP`;
}

// Schalter für die Tempo-Zeile (PUT /api/einstellungen); nur textContent, danach Status neu laden
function tempoSchalter(an) {
  const knopf = el('button', { type: 'button', class: 'tempo-schalter', role: 'switch', 'aria-checked': String(an) }, an ? 'Скрыть темп' : 'Показывать темп');
  knopf.addEventListener('click', async () => {
    knopf.disabled = true;
    try {
      const r = await fetch('/api/einstellungen', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tempoAnzeigen: !an }) });
      if (!r.ok) throw new Error(r.status);
      laden();
    } catch { knopf.disabled = false; knopf.textContent = 'Не получилось, ещё раз'; }
  });
  return knopf;
}

// Nimmt "пройдено" zurück (DELETE …/erledigt), danach Status neu laden
function zurueckKnopf(l, text = 'Отменить') {
  const k = el('button', { type: 'button', class: 'zurueck', 'aria-label': `Отменить: ${l.titel}` }, text);
  k.addEventListener('click', async () => {
    k.disabled = true;
    try {
      const r = await fetch(`/api/lektion/${encodeURIComponent(l.id)}/erledigt`, { method: 'DELETE' });
      if (!r.ok) throw new Error(r.status);
      laden();
    } catch { k.disabled = false; k.textContent = 'Не получилось, ещё раз'; }
  });
  return k;
}

function weiterKarte(s, tempoAn) {
  if (!s.aktuell) {
    return el('section', { class: 'karte weiter' }, el('div', { class: 'links' }, el('h1', {}, 'Все уроки пройдены')));
  }
  const a = s.aktuell;
  const kap = s.kapitel.find((k) => k.id === a.kapitelId);
  const links = el('div', { class: 'links' },
    el('span', { class: 'ueber' }, `Продолжить · Глава ${a.kapitelNr}, урок ${a.nr}`),
    el('h1', {}, a.titel),
    el('div', { class: 'balken-zeile' }, balken(kap.gesamt ? kap.erledigt / kap.gesamt : 0), el('span', { class: 'klein' }, `Глава ${a.kapitelNr}: ${kap.erledigt} из ${kap.gesamt}`)));
  if (s.tempo !== null) {
    const t = s.tempo;
    const text = t === 0 ? 'Темп: точно по плану' : t > 0 ? `Темп: +${dezimal.format(t)} ч к плану` : `Темп: −${dezimal.format(-t)} ч от плана`;
    const info = el('span', { id: 'tempo-info', hidden: '' }, 'Сколько часов ты впереди (+) или позади (−) равномерного плана до цели. Это не срок и не оценка.');
    const i = el('button', { type: 'button', 'aria-label': 'Что это значит?', 'aria-expanded': 'false' }, 'i');
    i.addEventListener('click', () => { info.hidden = !info.hidden; i.setAttribute('aria-expanded', String(!info.hidden)); });
    links.append(el('div', { class: 'tempo' }, el('span', {}, text), i, info, tempoSchalter(true)));
  } else if (!tempoAn) {
    links.append(el('div', { class: 'tempo' }, tempoSchalter(false)));
  }
  const erledigtBtn = el('button', { type: 'button', class: 'btn zweit' }, 'Отметить пройденным');
  erledigtBtn.addEventListener('click', async () => {
    erledigtBtn.disabled = true;
    try {
      const r = await fetch(`/api/lektion/${encodeURIComponent(a.lektionId)}/erledigt`, { method: 'POST' });
      if (!r.ok) throw new Error(r.status);
      laden();
    } catch { erledigtBtn.disabled = false; erledigtBtn.textContent = 'Не получилось, ещё раз'; }
  });
  const aktionen = el('div', { class: 'aktionen' },
    el('a', { href: `helfer.html?lektion=${encodeURIComponent(a.lektionId)}`, class: 'btn primaer' }, 'Разобрать с помощником'),
    erledigtBtn);
  // Zuletzt erledigte Lektion gut sichtbar zurücknehmbar
  const letzte = s.kapitel.flatMap((k) => k.lektionen).filter((l) => l.erledigt && l.erledigtAm).sort((x, y) => y.erledigtAm.localeCompare(x.erledigtAm))[0];
  if (letzte) links.append(el('div', { class: 'klein' }, `Последний пройденный: ${letzte.titel} · `, zurueckKnopf(letzte)));
  return el('section', { class: 'karte weiter' }, links, aktionen);
}

// Aufklappbare Liste der erledigten Lektionen eines Kapitels, je mit "Отменить"
function erledigtListe(k) {
  const fertige = k.lektionen.filter((l) => l.erledigt);
  if (!fertige.length) return [];
  const ul = el('ul', { style: 'list-style:none;margin:6px 0 0;padding:0' });
  for (const l of fertige) ul.append(el('li', {}, el('span', {}, l.titel), zurueckKnopf(l)));
  return [el('details', { class: 'erledigt-liste' }, el('summary', {}, 'Пройденные уроки'), ul)];
}

function kapitelKarten(s) {
  const aktuellId = s.aktuell?.kapitelId;
  const idxAktuell = s.kapitel.findIndex((k) => k.id === aktuellId);
  const reihe = el('section', { class: 'reihe' });
  s.kapitel.forEach((k, i) => {
    const fertig = k.gesamt > 0 && k.erledigt === k.gesamt;
    const tag = fertig ? 'ГОТОВО' : i === idxAktuell ? 'ИДЁТ' : (idxAktuell >= 0 && i === idxAktuell + 1) ? 'ДАЛЕЕ' : 'ЗАКРЫТО';
    const deckkraft = fertig || i === idxAktuell ? 1 : tag === 'ДАЛЕЕ' ? 0.85 : 0.7;
    reihe.append(el('div', { class: `karte kapitel${i === idxAktuell ? ' laeuft' : ''}`, style: `opacity:${deckkraft}` },
      el('span', { class: 'tag' }, tag),
      el('span', { class: 'titel' }, k.titel),
      balken(k.gesamt ? k.erledigt / k.gesamt : 0, 'max-width:none;height:6px'),
      el('span', { class: 'klein' }, `${k.erledigt} из ${k.gesamt} ${lektionen(k.gesamt)}`),
      ...erledigtListe(k),
      el('span', { class: 'fuss' }, `Босс: ${k.boss ?? '—'} · Приз: ${k.geschenk ? 'есть' : '—'}`)));
  });
  return reihe;
}

function skillKarte(s) {
  const aktSkill = s.aktuell?.skill;
  const raster = el('div', { class: 'skills' });
  for (const sk of s.skills) {
    let notiz, farbe = 'var(--muted)';
    if (sk.rostig) { notiz = 'пора повторить'; farbe = 'var(--rust)'; }
    else if (sk.id === aktSkill) { notiz = 'учишь сейчас'; farbe = 'var(--accent-text)'; }
    else if (sk.stand >= 1) { notiz = 'освоено'; farbe = 'var(--ok)'; }
    else if (sk.stand > 0) { notiz = 'в форме'; farbe = 'var(--ok)'; }
    else notiz = 'впереди';
    const w = el('div', { class: 'balken' }, el('div', { style: `width:${Math.round(sk.stand * 100)}%;${sk.rostig ? 'background:var(--rust)' : ''}` }));
    w.style.maxWidth = 'none';
    raster.append(el('div', { class: 'skill' },
      el('div', { class: 'kopf' }, el('span', {}, name(sk.id)), el('span', {}, sk.stand > 0 ? `${Math.round(sk.stand * 100)}%` : '—')),
      w, el('span', { class: 'notiz', style: `color:${farbe}` }, notiz)));
  }
  return el('div', { class: 'karte skills-karte' }, el('span', { style: 'font-weight:700' }, 'Навыки'), raster);
}

// Zu Kapitelbeginn (noch keine Lektion erledigt, Geschenk nie gefragt): optionale Frage nach dem Geschenk
function geschenkFrage(s) {
  const k = s.aktuell && s.kapitel.find((x) => x.id === s.aktuell.kapitelId);
  if (!k || k.erledigt > 0 || k.geschenkGefragt) return null;
  const eingabe = el('input', { type: 'text', maxlength: '200', 'aria-label': 'Подарок', placeholder: 'Например: поход в кино', autocomplete: 'off' });
  const senden = async (text, knopf) => {
    knopf.disabled = true;
    try {
      const r = await fetch(`/api/kapitel/${encodeURIComponent(k.id)}/geschenk`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
      if (!r.ok) throw new Error(r.status);
      laden();
    } catch { knopf.disabled = false; knopf.textContent = 'Не получилось, ещё раз'; }
  };
  const ja = el('button', { type: 'button', class: 'btn primaer' }, 'Сохранить');
  const nein = el('button', { type: 'button', class: 'btn zweit' }, 'Пропустить');
  ja.addEventListener('click', () => senden(eingabe.value.trim(), ja));
  nein.addEventListener('click', () => senden('', nein));
  return el('div', { class: 'karte geschenk-frage' },
    el('span', { style: 'font-weight:700' }, 'Какой подарок себе за эту главу?'),
    el('span', { class: 'klein' }, `Глава «${k.titel}». Необязательно.`),
    eingabe, el('div', { class: 'aktionen' }, ja, nein));
}

function rechteSpalte(s) {
  const spalte = el('div', { class: 'rechts' });
  const frage = geschenkFrage(s);
  if (frage) spalte.append(frage);
  if (s.wiederholungFaellig.length) {
    const w = s.wiederholungFaellig[0];
    spalte.append(el('div', { class: 'karte warn' },
      el('span', { style: 'font-weight:700' }, 'Повторение готово'),
      el('span', { class: 'text' }, `${w.titel} · ${s.konstanten.fragenWiederholung} ${voprosy(s.konstanten.fragenWiederholung)} · +${s.konstanten.xpWiederholung} XP`),
      el('a', { href: `helfer.html?wiederholung=${encodeURIComponent(w.id)}` }, 'Начать')));
  }
  const idx = s.aktuell ? s.kapitel.findIndex((k) => k.id === s.aktuell.kapitelId) : -1;
  const k = s.kapitel.find((x, i) => i >= Math.max(idx, 0) && x.geschenk && x.erledigt < x.gesamt) ?? s.kapitel.find((x) => x.geschenk && x.erledigt < x.gesamt);
  if (k) {
    const rest = k.gesamt - k.erledigt;
    spalte.append(el('div', { class: 'karte geschenk' },
      el('span', { style: 'font-weight:700' }, `Приз за главу «${k.titel}»`),
      el('span', { class: 'klein', style: 'font-size:14px' }, `${k.geschenk} — ещё ${rest} ${lektionen(rest)} и босс`)));
  }
  return spalte;
}

async function laden() {
  const inhalt = document.getElementById('inhalt');
  let s, tempoAn = true;
  try {
    const r = await fetch('/api/status');
    if (!r.ok) throw new Error(r.status);
    s = await r.json();
    try { tempoAn = (await (await fetch('/api/einstellungen')).json()).tempoAnzeigen !== false; } catch { /* Standard: an */ }
  } catch {
    inhalt.replaceChildren(el('p', { class: 'fehler' }, 'Не удалось загрузить данные. Обнови страницу.'));
    return;
  }
  kopf(s);
  const unten = el('section', { class: 'reihe' }, skillKarte(s), rechteSpalte(s));
  inhalt.replaceChildren(weiterKarte(s, tempoAn), kapitelKarten(s), unten);
}

initThema(document.getElementById('thema-knopf'));
laden();
