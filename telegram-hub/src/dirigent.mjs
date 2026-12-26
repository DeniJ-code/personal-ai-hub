// Dirigent (seit 14.12.2026): Die 🧭 Zentrale ist ein Gehirn für alle Topics.
// • Rückkanal: Weitergaben der Zentrale bilden eine Gruppe; sind alle Fach-Topics fertig (oder nach 20 min),
//   bekommt die Zentrale die Ergebnisse als neuen Lauf zurück. Höchstens MAX_RUNDEN Runden pro Nachricht des Besitzers.
// • Lagebild: LAGE.md (pflegt die Zentrale) kommt in die Anweisung jedes Topics.
// • Tagebuch: kurze Frage/Antwort jedes Laufs, für die Abendrunde der Zentrale (14 Tage).
// Ohne Telegram-Import, damit es ohne Bot testbar ist. sp = { lade(name, standard), speichere(name, wert) }.
import { readFileSync, appendFileSync, mkdirSync, readdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { ortszeit, STANDARD_ZEITZONE } from "./zeit.mjs";

export const MAX_RUNDEN = 3;
export const SAMMEL_MS = 20 * 60 * 1000;
const ERGEBNIS_MAX = 3500;
const LAGE_MAX = 4000;
const TAGEBUCH_TAGE = 14;
const DATEI = "dirigent.json";
// Pfad des Lagebilds: LAGE_DATEI oder <Ordner der Zentrale>/lage/LAGE.md (siehe claude-lauf.mjs)
export const LAGE_DATEI = process.env.LAGE_DATEI || "";

export function neueGruppe(sp, { runde, ziele, stumm = false, jetzt = Date.now() }) {
  const alle = sp.lade(DATEI, {});
  const id = randomBytes(5).toString("hex");
  alle[id] = { runde, offen: [...ziele], ergebnisse: [], start: jetzt, ...(stumm ? { stumm: true } : {}) };
  sp.speichere(DATEI, alle);
  return id;
}

// Ergebnis eines Fach-Topics eintragen. Rückgabe: die fertige Gruppe (dann aus dem Speicher entfernt) oder null.
export function ergebnis(sp, id, ziel, text) {
  const alle = sp.lade(DATEI, {});
  const g = alle[id];
  if (!g) return null;
  const i = g.offen.indexOf(ziel);
  if (i < 0) return null;
  g.offen.splice(i, 1);
  g.ergebnisse.push({ ziel, text: String(text ?? "") });
  if (g.offen.length) { sp.speichere(DATEI, alle); return null; }
  delete alle[id];
  sp.speichere(DATEI, alle);
  return g;
}

// Gruppen, die länger als SAMMEL_MS warten: herausnehmen und mit Teilergebnis zurückgeben.
export function faellige(sp, jetzt = Date.now()) {
  const alle = sp.lade(DATEI, {});
  const raus = [];
  for (const [id, g] of Object.entries(alle)) {
    if (jetzt - g.start > SAMMEL_MS) { raus.push(g); delete alle[id]; }
  }
  if (raus.length) sp.speichere(DATEI, alle);
  return raus;
}

const kuerze = (t, max) => (t.length > max ? t.slice(0, max) + "\n[… gekürzt]" : t);

export function ruecklaufText(g) {
  const teile = g.ergebnisse.map((e) => `── ${e.ziel} ──\n${kuerze(e.text.trim(), ERGEBNIS_MAX)}`);
  for (const z of g.offen || []) teile.push(`── ${z} ──\n(keine Antwort innerhalb von 20 min)`);
  const letzte = g.runde >= MAX_RUNDEN;
  return `[📬 Rückmeldung an den Dirigenten – Runde ${g.runde}/${MAX_RUNDEN}, der Besitzer hat nichts Neues geschrieben]\n` +
    `Die Fach-Topics haben deine Weitergaben bearbeitet. Ergebnisse:\n\n${teile.join("\n\n")}\n\n` +
    `Fasse für den Besitzer kurz zusammen, was erledigt ist und was offen bleibt oder seine Entscheidung braucht. ` +
    `Aktualisiere LAGE.md, falls sich etwas Wichtiges geändert hat. ` +
    (letzte
      ? "Das war die letzte Runde: keine weitere WEITERGABE, offene Punkte nur an den Besitzer berichten."
      : "Nur wenn wirklich noch ein Schritt fehlt: weitere WEITERGABE-Zeilen.") +
    (g.stumm ? " STILLER MODUS: Muss niemand etwas entscheiden oder wissen, antworte nur mit dem Wort STILL (dann wird nichts gesendet)." : "");
}

export function leseLage(pfad = LAGE_DATEI) {
  let t;
  try { t = readFileSync(pfad, "utf8").trim(); } catch { return ""; }
  return t ? kuerze(t, LAGE_MAX) : "";
}

// Tagebuch: eine Zeile pro Lauf, Tagesdateien (Kalendertag in der Zeitzone des Bots), ältere als 14 Tage weg.
export function notiere(stateDir, { topic, frage, antwort }, jetzt = new Date(), zeitzone = STANDARD_ZEITZONE) {
  const ordner = join(stateDir, "tagebuch");
  mkdirSync(ordner, { recursive: true, mode: 0o700 });
  const { tag } = ortszeit(jetzt, zeitzone);
  const zeile = { zeit: jetzt.toISOString(), topic, frage: String(frage ?? "").slice(0, 400), antwort: String(antwort ?? "").slice(0, 1200) };
  appendFileSync(join(ordner, `${tag}.jsonl`), JSON.stringify(zeile) + "\n", { mode: 0o600 });
  const grenze = new Date(jetzt.getTime() - TAGEBUCH_TAGE * 864e5).toISOString().slice(0, 10);
  for (const n of readdirSync(ordner)) {
    if (/^\d{4}-\d{2}-\d{2}\.jsonl$/.test(n) && n.slice(0, 10) < grenze) {
      try { unlinkSync(join(ordner, n)); } catch { /* egal */ }
    }
  }
}

export const tagebuchPfad = (stateDir, tag) => join(stateDir, "tagebuch", `${tag}.jsonl`);
