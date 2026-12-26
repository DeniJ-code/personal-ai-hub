// Kalendertage in der Zeitzone der App und Serie mit Freezes.
// Die Zeitzone ist eine Einstellung: "zeitzone" in config/config.json (IANA-Name), ohne Angabe UTC.
export const STANDARD_ZEITZONE = 'UTC';
const formate = new Map(); // ein Formatierer je Zeitzone

// Prüft den IANA-Namen; leer → UTC, ungültig → Fehler mit klarer Meldung.
export function pruefeZeitzone(zone) {
  const z = String(zone ?? '').trim() || STANDARD_ZEITZONE;
  try {
    new Intl.DateTimeFormat('sv-SE', { timeZone: z });
  } catch {
    throw new Error(`config: zeitzone "${z}" ist keine gültige IANA-Zeitzone (Beispiele: UTC, America/New_York)`);
  }
  return z;
}

// Zeitpunkt (ISO) → Kalendertag 'YYYY-MM-DD' in der Zeitzone
export function ortstag(isoZeit, zeitzone = STANDARD_ZEITZONE) {
  let format = formate.get(zeitzone);
  if (!format) {
    format = new Intl.DateTimeFormat('sv-SE', { timeZone: zeitzone });
    formate.set(zeitzone, format);
  }
  return format.format(new Date(isoZeit));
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
