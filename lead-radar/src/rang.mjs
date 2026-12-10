// Vorsortierung: Nähe zum Wohnort (Kern-Bezirke zuerst, anpassbar) und Budget-Größe.
import { bezirkAusPlz } from "./anfrage.mjs";

export const KERN = [13, 12, 14, 15, 23];
export const ERWEITERT = [5, 6, 7, 10, 16];

const REMOTE = /remote|\bferne\b/i;
const WIEN = /wien|vienna/i;
const OESTERREICH = /^(AT|Österreich|Austria)$/i;

/** 1 Kern-Bezirk, 2 erweitert, 3 übriges Wien, 4 Österreich/Remote, 5 Rest. */
export function stufe(a) {
  const bezirk = bezirkAusPlz(a.plz);
  if (bezirk != null) {
    if (KERN.includes(bezirk)) return 1;
    if (ERWEITERT.includes(bezirk)) return 2;
    return 3;
  }
  // Wien ohne PLZ: Bezirk unbekannt
  if (WIEN.test(a.ort ?? "")) return 3;
  if (REMOTE.test(`${a.titel ?? ""} ${a.text ?? ""} ${a.ort ?? ""}`)) return 4;
  if (OESTERREICH.test(String(a.land ?? "").trim())) return 4;
  // freelancer.at ist eine österreichische Plattform
  if (a.quelle === "freelancer_at" && a.land == null) return 4;
  return 5;
}

/** Kleines Budget: Maximum unter 100. Ohne Budget → nicht klein. */
export function klein(a) {
  if (a.budget?.art === "stunde") return false; // Stundensatz ist kein Festpreis
  const max = a.budget?.max;
  return typeof max === "number" && max < 100;
}

/** Erst nicht-kleine nach Stufe, dann kleine nach Stufe; gleiche Stufe: neueres Datum zuerst. */
export function sortiere(anfragen) {
  return [...anfragen].sort(
    (x, y) =>
      Number(klein(x)) - Number(klein(y)) ||
      stufe(x) - stufe(y) ||
      String(y.datum ?? "").localeCompare(String(x.datum ?? "")),
  );
}
