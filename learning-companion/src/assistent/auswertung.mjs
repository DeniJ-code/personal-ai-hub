// Endblock der Antwort auslesen: ```lern-auswertung {json} ```
const START = '```lern-auswertung';

// Nimmt den LETZTEN Block (frühere zitierte Beispiele stören nicht), entfernt nur ihn,
// Text davor und danach bleibt. Fehlender oder kaputter Block: auswertung = null, Text unverändert.
export function trenneAuswertung(text) {
  const t = String(text ?? '');
  const von = t.lastIndexOf(START);
  if (von < 0) return { sichtbar: t, auswertung: null };
  const rest = t.slice(von + START.length);
  const ende = rest.indexOf('```');
  if (ende < 0) return { sichtbar: t, auswertung: null };
  try {
    const obj = JSON.parse(rest.slice(0, ende));
    if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('kein Objekt');
    const sichtbar = (t.slice(0, von) + rest.slice(ende + 3)).trim();
    return { sichtbar, auswertung: obj };
  } catch {
    return { sichtbar: t, auswertung: null };
  }
}
