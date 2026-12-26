// Tempo: Stunden voraus (+) oder hinten (−) gegenüber linearem Plan, auf 0,5 gerundet.
// Eine gruppe zählt einmal (Stunden der ersten Lektion der Gruppe).
const tagNr = (s) => Date.parse(s + 'T00:00:00Z') / 86400000;

export function tempo(lp, erledigtIds, heute, startDatum, zielDatum) {
  const gesehen = new Set();
  let gesamt = 0;
  let erledigt = 0;
  for (const k of lp.kapitel) {
    for (const l of k.lektionen) {
      if (l.gruppe) {
        if (gesehen.has(l.gruppe)) continue;
        gesehen.add(l.gruppe);
        gesamt += l.stunden;
        if (k.lektionen.some((x) => x.gruppe === l.gruppe && erledigtIds.has(x.id))) erledigt += l.stunden;
      } else {
        gesamt += l.stunden;
        if (erledigtIds.has(l.id)) erledigt += l.stunden;
      }
    }
  }
  const spanne = tagNr(zielDatum) - tagNr(startDatum);
  const anteil = spanne > 0 ? Math.min(1, Math.max(0, (tagNr(heute) - tagNr(startDatum)) / spanne)) : (tagNr(heute) >= tagNr(zielDatum) ? 1 : 0);
  return Math.round((erledigt - gesamt * anteil) * 2) / 2 + 0;
}
