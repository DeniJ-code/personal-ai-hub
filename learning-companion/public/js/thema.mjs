// Thema: automatisch Nacht 19:00–7:00 (Europe/Vienna); der Schalter überschreibt und wird gespeichert.
const stundeWien = () => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Vienna', hour: '2-digit', hourCycle: 'h23' }).format(new Date()));
export const istNacht = (thema) => (thema === 'nacht' ? true : thema === 'tag' ? false : (stundeWien() >= 19 || stundeWien() < 7));

const SONNE = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"></path></svg>';
const MOND = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"></path></svg>';

// Wahl zusätzlich lokal merken, damit das Inline-Skript im <head> sie vor dem ersten Zeichnen kennt
function merke(thema) {
  try { if (thema === 'tag' || thema === 'nacht') localStorage.setItem('thema', thema); else localStorage.removeItem('thema'); } catch { /* egal */ }
}

function anwenden(thema, knopf) {
  const nacht = istNacht(thema);
  document.documentElement.dataset.thema = nacht ? 'nacht' : 'tag';
  if (knopf) {
    knopf.innerHTML = nacht ? SONNE : MOND;
    knopf.setAttribute('aria-label', nacht ? 'Светлый режим' : 'Ночной режим');
  }
}

export async function initThema(knopf) {
  let thema = 'auto';
  try { thema = localStorage.getItem('thema') ?? 'auto'; } catch { /* egal */ }
  anwenden(thema, knopf); // sofort nach Uhrzeit, danach gespeicherte Wahl
  try { thema = (await (await fetch('/api/einstellungen')).json()).thema ?? 'auto'; merke(thema); } catch { /* offline: bei auto bleiben */ }
  anwenden(thema, knopf);
  knopf?.addEventListener('click', async () => {
    thema = istNacht(thema) ? 'tag' : 'nacht';
    merke(thema);
    anwenden(thema, knopf);
    try { await fetch('/api/einstellungen', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ thema }) }); } catch { /* egal */ }
  });
}
