// Trophäen-Seite: Kapitel mit Boss-Projekt, Status und GitHub-Link (nur textContent, kein innerHTML mit Daten).
import { initThema } from './thema.mjs';

function el(tag, attrs = {}, ...kinder) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else e.setAttribute(k, v);
  }
  for (const k of kinder) e.append(k);
  return e;
}
const datum = (iso) => new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Vienna', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso));
const istGithub = (u) => { try { const x = new URL(u); return x.protocol === 'https:' && x.hostname === 'github.com'; } catch { return false; } };

function karte(t) {
  const fertig = !!t.erledigtAm;
  const k = el('div', { class: `karte troph${fertig ? ' fertig' : ''}` },
    el('span', { class: 'tag' }, fertig ? 'ГОТОВО' : 'ВПЕРЕДИ'),
    el('span', { class: 'titel', style: 'font-weight:700' }, `Глава ${t.nr}: ${t.titel}`),
    el('span', {}, `Босс: ${t.boss ?? '—'}`));
  if (t.beschreibung) k.append(el('span', { class: 'klein' }, t.beschreibung));
  if (fertig) k.append(el('span', { class: 'klein' }, `Пройден: ${datum(t.erledigtAm)}`));
  if (t.githubUrl && istGithub(t.githubUrl)) k.append(el('a', { href: t.githubUrl, target: '_blank', rel: 'noopener noreferrer' }, 'Проект на GitHub'));
  if (t.boss && !fertig) {
    const eingabe = el('input', { type: 'url', placeholder: 'Ссылка на GitHub (необязательно)', 'aria-label': 'Ссылка на GitHub', autocomplete: 'off' });
    const knopf = el('button', { type: 'button', class: 'btn primaer' }, 'Босс пройден');
    const meldung = el('span', { class: 'klein', role: 'status' });
    knopf.addEventListener('click', async () => {
      knopf.disabled = true;
      meldung.textContent = '';
      const link = eingabe.value.trim();
      try {
        const r = await fetch(`/api/kapitel/${encodeURIComponent(t.kapitelId)}/boss`, {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(link ? { githubUrl: link } : {}),
        });
        if (r.status === 400) { meldung.textContent = 'Нужна ссылка вида https://github.com/…'; knopf.disabled = false; return; }
        if (!r.ok) throw new Error(r.status);
        laden();
      } catch { meldung.textContent = 'Не получилось, попробуй ещё раз'; knopf.disabled = false; }
    });
    k.append(el('div', { class: 'troph-form' }, eingabe, knopf), meldung);
  }
  return k;
}

async function laden() {
  const inhalt = document.getElementById('inhalt');
  try {
    const [t, s] = await Promise.all([fetch('/api/trophaeen'), fetch('/api/status')]);
    if (!t.ok || !s.ok) throw new Error('fehler');
    const liste = await t.json();
    const status = await s.json();
    document.getElementById('serie').textContent = `${status.serie.tage} дн.`;
    document.getElementById('rang').textContent = `${status.rang.name} · ${status.xp} XP`;
    inhalt.replaceChildren(el('h1', {}, 'Трофеи'), el('div', { class: 'troph-liste' }, ...liste.map(karte)));
  } catch {
    inhalt.replaceChildren(el('p', { class: 'fehler' }, 'Не удалось загрузить данные. Обнови страницу.'));
  }
}

initThema(document.getElementById('thema-knopf'));
laden();
