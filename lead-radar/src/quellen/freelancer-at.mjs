// Parser für Auftragslisten auf freelancer.at (Regex auf die echte Seitenstruktur, keine Abhängigkeiten).
// Jeder Eintrag steht in <div class="newContentBox projectResult"> mit Titel-Link /j/<slug>/<id>,
// Budget, "Platziert:", "Ort:", "Status:" und gekürzter Beschreibung.
import { leseBudget, entschluesseln } from "../anfrage.mjs";

const MONATE = {
  jan: 1, feb: 2, mar: 3, "mär": 3, maer: 3, apr: 4, mai: 5, may: 5, jun: 6, jul: 7,
  aug: 8, sep: 9, okt: 10, oct: 10, nov: 11, dez: 12, dec: 12,
};

/** Tags entfernen, Entities lesen, Leerraum glätten. */
function text(html) {
  return entschluesseln(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

/** Wert hinter "<Label>:</span>" bis zum Ende der Zelle (Budget enthält verschachtelte Spans). */
function feld(block, label) {
  const m = block.match(new RegExp(`${label}:</span>([\\s\\S]*?)</(?:div|span)>(?=\\s*(?:</div>|<div|<span class="col|$))`));
  return m ? m[1] : null;
}

/** "23 Jan" → "JJJJ-MM-TT"; Jahr so, dass das Datum nicht nach `heute` liegt. */
function leseDatum(roh, heute) {
  const m = /^(\d{1,2})\s+([A-Za-zÄäÖöÜü]+)\.?$/.exec(roh ?? "");
  if (!m) return null;
  const monat = MONATE[m[2].toLowerCase().slice(0, 3)];
  const tag = Number(m[1]);
  if (!monat || tag < 1 || tag > 31) return null;
  const mk = (jahr) => new Date(Date.UTC(jahr, monat - 1, tag));
  let jahr = heute.getUTCFullYear();
  if (mk(jahr) > heute) jahr -= 1;
  const d = mk(jahr);
  if (d.getUTCMonth() !== monat - 1) return null; // z. B. 31 Feb
  return d.toISOString().slice(0, 10);
}

export function parse(html, seitenUrl, heute = new Date()) {
  const ergebnis = [];
  const gesehen = new Set();
  const teile = String(html ?? "").split(/<div class="[^"]*\bprojectResult\b[^"]*">/).slice(1);
  for (const block of teile) {
    const a = block.match(/<a href="([^"]*\/j\/[^"]*?\/(\d+))"[^>]*>([\s\S]*?)<\/a>/);
    if (!a) continue;
    const id = `freelancer_at:${a[2]}`;
    if (gesehen.has(id)) continue;
    gesehen.add(id);
    let link;
    try {
      link = new URL(entschluesseln(a[1]), seitenUrl).href;
    } catch {
      continue;
    }
    const budgetRoh = feld(block, "Budget");
    const ort = feld(block, "Ort");
    const status = feld(block, "Status");
    const ortText = ort ? text(ort) : "";
    const beschr = block.match(/class="projectResultDescription">([\s\S]*?)<\/div>/);
    const platziert = feld(block, "Platziert");
    ergebnis.push({
      id,
      quelle: "freelancer_at",
      titel: text(a[3]),
      text: beschr ? text(beschr[1]) : "",
      budget: budgetRoh ? leseBudget(text(budgetRoh)) : null,
      ort: ortText || null,
      plz: (ortText.match(/\b(\d{4})\b/) ?? [])[1] ?? null,
      land: /\b(wien|vienna|austria|österreich)\b/i.test(ortText) ? "AT" : null,
      datum: leseDatum(platziert ? text(platziert) : null, heute),
      link,
      offen: status ? /offen/i.test(text(status)) : false,
    });
  }
  return ergebnis;
}
