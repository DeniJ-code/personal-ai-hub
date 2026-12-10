// XP-Werte und Ränge (reine Funktionen).
export const XP = { lektion: 20, wiederholung: 30, sandbox: 50, boss: 150 };

// Besprechung: 20 + 20 × richtig/gestellt (0 Fragen = 20)
export function besprechungXp(gestellt, richtig) {
  if (!(gestellt > 0)) return 20;
  return Math.round(20 + (20 * Math.min(richtig, gestellt)) / gestellt);
}

const RAENGE = [
  { name: 'Trainee', ab: 0 },
  { name: 'Junior', ab: 500 },
  { name: 'Developer', ab: 1500 },
  { name: 'Engineer', ab: 3500 },
  { name: 'AI Engineer', ab: 6000 },
  { name: 'AI Product Engineer', ab: 10000 },
];

export function rang(xpGesamt) {
  let i = 0;
  while (i + 1 < RAENGE.length && xpGesamt >= RAENGE[i + 1].ab) i++;
  const n = RAENGE[i + 1];
  return { name: RAENGE[i].name, ab: RAENGE[i].ab, naechster: n ? { name: n.name, ab: n.ab } : null };
}
