// Bekannt-Liste: merkt sich, welche Anfragen schon gemeldet oder verworfen wurden.
// Datei daten/bekannt.json = { "<id>": { kurz, quelle, titel, link, gesehen, ergebnis, messageId } }
import { readFileSync, writeFileSync, renameSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { kurzId } from "./anfrage.mjs";

/** Bekannt-Liste lesen. Fehlende Datei → {}. */
export function ladeBekannt(pfad) {
  try {
    return JSON.parse(readFileSync(pfad, "utf8"));
  } catch (e) {
    if (e.code === "ENOENT") return {};
    throw e;
  }
}

/** Nur neue, offene Anfragen; Duplikate (gleiche id) fallen weg. */
export function nurNeue(anfragen, bekannt) {
  const gesehen = new Set();
  const res = [];
  for (const a of anfragen) {
    if (a.offen === false || bekannt[a.id] || gesehen.has(a.id)) continue;
    gesehen.add(a.id);
    res.push(a);
  }
  return res;
}

/** Anfrage in die Bekannt-Liste eintragen und atomar speichern (.tmp, dann umbenennen). */
export function merke(pfad, bekannt, anfrage, { ergebnis, messageId = null }) {
  bekannt[anfrage.id] = {
    kurz: kurzId(anfrage.id),
    quelle: anfrage.quelle,
    titel: anfrage.titel,
    link: anfrage.link,
    gesehen: new Date().toISOString(),
    ergebnis,
    messageId,
  };
  mkdirSync(dirname(pfad), { recursive: true });
  const tmp = pfad + ".tmp";
  writeFileSync(tmp, JSON.stringify(bekannt, null, 2));
  renameSync(tmp, pfad);
}
