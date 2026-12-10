// Parser für Auftragslisten auf freebeen.com (Regex auf die echte Seitenstruktur, keine Abhängigkeiten).
// Jeder Eintrag ist <a href=?obj=<id> class=card> mit <h3>Titel, <p>Text, Ort/Land/Datum und Budget/Preisart.
import { leseBudget, entschluesseln } from "../anfrage.mjs";

const LAENDER = { deutschland: "DE", "österreich": "AT", oesterreich: "AT", schweiz: "CH" };

/** Tags entfernen, Entities lesen, Leerraum glätten. */
function text(html) {
  return entschluesseln(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

/** "heute" → Abrufdatum, "09.12.2026" → "2026-12-09", sonst null. */
function leseDatum(roh, heute) {
  if (/^heute$/i.test(roh)) return heute.toISOString().slice(0, 10);
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(roh);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1])));
  if (d.getUTCMonth() !== Number(m[2]) - 1) return null; // z. B. 31.02.
  return d.toISOString().slice(0, 10);
}

export function parse(html, seitenUrl, heute = new Date()) {
  const ergebnis = [];
  const gesehen = new Set();
  const teile = String(html ?? "").split(/<a href=\??["']?\?obj=/).slice(1);
  for (const roh of teile) {
    const ende = roh.indexOf("</a>");
    if (ende < 0) continue; // abgeschnittener Eintrag
    const block = roh.slice(0, ende);
    const obj = (block.match(/^(\d+)/) ?? [])[1];
    const h3 = block.match(/<h3>([\s\S]*?)<\/h3>/);
    if (!obj || !h3) continue;
    const id = `freebeen:${obj}`;
    if (gesehen.has(id)) continue;
    gesehen.add(id);
    let link;
    try {
      link = new URL(`?obj=${obj}`, "https://freebeen.com/").href;
    } catch {
      continue;
    }
    const beschr = block.match(/<p>([\s\S]*?)<\/p>/);
    // Ortszelle: "<PLZ> <Ort><br><Land> · <Datum>"
    const meta = block.match(/<span>([^<]*)<br>([^<]*)<\/span>/);
    const ortText = meta ? text(meta[1]) : "";
    const [landRoh, datumRoh] = meta ? text(meta[2]).split("·").map((x) => x.trim()) : [];
    const om = /^(\d{4,5})\s+(.*)$/.exec(ortText);
    // Preiszelle: "<b>850 €</b><br>Festpreis"
    const preis = block.match(/<span style=text-align:right>([\s\S]*?)<\/span>/);
    ergebnis.push({
      id,
      quelle: "freebeen",
      titel: text(h3[1]),
      text: beschr ? text(beschr[1]) : "",
      budget: preis ? leseBudget(text(preis[1])) : null,
      ort: (om ? om[2] : ortText) || null,
      plz: om ? om[1] : null,
      land: LAENDER[(landRoh ?? "").toLowerCase()] ?? (landRoh || null),
      datum: leseDatum(datumRoh ?? "", heute),
      link,
      offen: true,
    });
  }
  return ergebnis;
}
