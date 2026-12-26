// Rost: Skill ohne Aktivität seit mehr als 10 Tagen.
const TAG_MS = 86400000;

export function rostig(letzteAktivitaet, heute) {
  if (!letzteAktivitaet) return false;
  const diff = Math.round((Date.parse(heute + 'T00:00:00Z') - Date.parse(letzteAktivitaet + 'T00:00:00Z')) / TAG_MS);
  return diff > 10;
}
