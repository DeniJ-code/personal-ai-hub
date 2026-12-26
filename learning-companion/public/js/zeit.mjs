// Zeitzone der App im Browser. Sie steht in der Config des Servers ("zeitzone") und kommt mit
// /api/einstellungen. Lokal gemerkt, damit das Inline-Skript im <head> sie vor dem ersten Zeichnen kennt.
// Noch nie geladen oder ungültig: undefined, dann gilt die Zeitzone des Geräts.
export function zeitzone() {
  try {
    const z = localStorage.getItem('zeitzone');
    if (z) { new Intl.DateTimeFormat('en-GB', { timeZone: z }); return z; }
  } catch { /* kein Speicher oder unbekannte Zone */ }
  return undefined;
}

export function merkeZeitzone(z) {
  try { if (typeof z === 'string' && z) localStorage.setItem('zeitzone', z); } catch { /* egal */ }
}
