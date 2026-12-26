// Tage (Europe/Vienna) und Serie mit Freezes.
const FORMAT = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Vienna' });

export function tagWien(isoZeit) {
  return FORMAT.format(new Date(isoZeit));
}

const TAG_MS = 86400000;
const tagNr = (s) => Math.round(Date.parse(s + 'T00:00:00Z') / TAG_MS);

// tage: aktive Tage 'YYYY-MM-DD' (unsortiert, Duplikate erlaubt).
// Je 7 aktive Tage in Folge +1 Freeze (max 3); ein Fehltag verbraucht einen Freeze,
// sonst beginnt die Serie neu. Ist heute noch nicht aktiv, ist es kein Fehltag.
export function serie(tage, heute) {
  const aktiv = new Set(tage.map(tagNr));
  const bis = tagNr(heute);
  const tageListe = [...aktiv].filter((n) => n <= bis);
  if (tageListe.length === 0) return { tage: 0, freezes: 0 };
  let streak = 0;
  let freezes = 0;
  for (let n = Math.min(...tageListe); n <= bis; n++) {
    if (aktiv.has(n)) {
      streak++;
      if (streak % 7 === 0) freezes = Math.min(3, freezes + 1);
    } else if (n === bis) {
      // heute noch offen
    } else if (freezes > 0) {
      freezes--;
    } else {
      streak = 0;
    }
  }
  return { tage: streak, freezes };
}
