// Lernpfad laden und prüfen (Kapitel > Lektionen). Daten kommen aus einer JSON-Datei (daten/lernpfad.json).
import { readFileSync } from 'node:fs';

export function ladeLernpfad(datei) {
  const lp = JSON.parse(readFileSync(datei, 'utf8'));
  if (!Array.isArray(lp.kapitel) || lp.kapitel.length === 0) throw new Error('Lernpfad: keine Kapitel');
  const kapitelIds = new Set();
  const lektionIds = new Set();
  for (const k of lp.kapitel) {
    if (!k.id || kapitelIds.has(k.id)) throw new Error(`Lernpfad: doppelte oder fehlende Kapitel-ID "${k.id}"`);
    kapitelIds.add(k.id);
    if (!Array.isArray(k.skills) || k.skills.length === 0) throw new Error(`Kapitel ${k.id}: keine skills`);
    if (!Array.isArray(k.lektionen) || k.lektionen.length === 0) throw new Error(`Kapitel ${k.id}: keine Lektionen`);
    for (const l of k.lektionen) {
      if (!l.id || lektionIds.has(l.id)) throw new Error(`Lernpfad: doppelte oder fehlende Lektion-ID "${l.id}"`);
      lektionIds.add(l.id);
      if (!k.skills.includes(l.skill)) throw new Error(`Lektion ${l.id}: unbekannter skill "${l.skill}" (Kapitel ${k.id})`);
      if (!(typeof l.stunden === 'number' && l.stunden > 0)) throw new Error(`Lektion ${l.id}: stunden muss > 0 sein`);
      l.gruppe ??= null;
      l.links ??= [];
      l.kapitel = k.id; // Rückverweis für spätere Auswertungen
    }
  }
  return lp;
}

export function alleLektionen(lp) {
  return lp.kapitel.flatMap((k) => k.lektionen);
}

export function findeLektion(lp, id) {
  return alleLektionen(lp).find((l) => l.id === id);
}
