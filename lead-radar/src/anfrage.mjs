// Gemeinsame Form einer Anfrage und kleine Hilfsfunktionen.
//
// Anfrage = {
//   id: "<quelle>:<eigeneId>", quelle, titel, text,
//   budget: { min: number|null, max: number|null, art: "fest"|"stunde"|null } | null,
//   ort, plz: string|null, land: "AT"|"DE"|"CH"|string|null,
//   datum: "JJJJ-MM-TT"|null, link, offen: boolean
// }
import { createHash } from "node:crypto";

/** Kurze, stabile ID (sha1, erste 10 Hex-Zeichen). */
export function kurzId(id) {
  return createHash("sha1").update(String(id)).digest("hex").slice(0, 10);
}

/** Wiener Bezirk aus der PLZ (1010–1230 → 1–23), sonst null. */
export function bezirkAusPlz(plz) {
  if (plz == null) return null;
  const s = String(plz).trim();
  if (!/^\d{4}$/.test(s)) return null;
  const n = Number(s);
  if (n < 1010 || n > 1230 || n % 10 !== 0) return null;
  return (n - 1000) / 10;
}

/** Budget aus Freitext lesen. Ohne Betrag → null. */
export function leseBudget(text) {
  if (!text) return null;
  // Zahlen mit Tausenderpunkt ("1.200") oder einfach ("350"); Dezimalteil wird ignoriert
  const ohneCent = String(text).replace(/,\d{1,2}(?!\d)/g, "");
  const zahlen = [...ohneCent.matchAll(/\d{1,3}(?:\.\d{3})+|\d+/g)].map((m) =>
    Number(m[0].replaceAll(".", "")),
  );
  if (zahlen.length === 0) return null;
  const art = /stunde|stundensatz|\bstd\b\.?|\/\s*h\b|pro\s*h\b|p\.?\s*st\b/i.test(text) ? "stunde" : "fest";
  const min = Math.min(zahlen[0], zahlen[zahlen.length - 1]);
  const max = Math.max(zahlen[0], zahlen[zahlen.length - 1]);
  return { min, max, art };
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  auml: "ä", ouml: "ö", uuml: "ü", Auml: "Ä", Ouml: "Ö", Uuml: "Ü", szlig: "ß", euro: "€", hellip: "…" };

/** HTML-Entities (benannt, dezimal, hex) in Zeichen umwandeln. */
export function entschluesseln(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-zA-Z]+);/g, (m, e) => {
    if (e[0] === "#") {
      const n = e[1] === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[e] ?? m;
  });
}
