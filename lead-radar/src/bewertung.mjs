// Bewertung der Kandidaten durch Claude (claude -p, ohne Werkzeuge).
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const appDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const promptPfad = join(appDir, "prompts", "bewertung.md");

/** Auftrag = Prompt + Kandidaten (nur die nötigen Felder) als JSON. */
export function baueAuftrag(kandidaten) {
  // Drei Backticks im Fremdtext würden den json-Block aufbrechen -> entschärfen
  const sicher = (s) => (typeof s === "string" ? s.replaceAll("```", "'''") : s);
  const kurz = kandidaten.map(({ id, quelle, titel, text, budget, ort, land, datum, link }) => ({
    id, quelle, titel: sicher(titel), text: sicher(text), budget, ort, land, datum, link,
  }));
  return readFileSync(promptPfad, "utf8") + "\n```json\n" + JSON.stringify(kurz, null, 2) + "\n```\n";
}

const FELDER = ["zusammenfassung", "warum", "preis", "entwurf"];
const leer = (s) => typeof s !== "string" || s.trim() === "";

/**
 * Letzten ```json-Block lesen und prüfen.
 * Jede id muss ein bekannter Kandidat sein. Fehlende Kandidaten sind erlaubt:
 * sie bleiben unbekannt und kommen morgen wieder.
 */
export function leseBewertung(text, kandidaten) {
  const bloecke = [...String(text).matchAll(/```json\s*\n([\s\S]*?)```/g)];
  if (bloecke.length === 0) throw new Error("Kein ```json-Block in der Antwort");
  let daten;
  try {
    daten = JSON.parse(bloecke[bloecke.length - 1][1]);
  } catch (e) {
    throw new Error("JSON-Block nicht lesbar: " + e.message);
  }
  if (!Array.isArray(daten)) throw new Error("JSON-Block ist kein Array");
  const bekannt = new Set(kandidaten.map((k) => k.id));
  const gesehen = new Set();
  const ergebnis = [];
  for (const b of daten) {
    if (!b || !bekannt.has(b.id)) throw new Error("Unbekannte id: " + b?.id);
    if (typeof b.passt !== "boolean") throw new Error("passt fehlt bei " + b.id);
    if (gesehen.has(b.id)) continue; // doppelte id: nur der erste Eintrag zählt
    gesehen.add(b.id);
    if (!b.passt && leer(b.grund)) throw new Error("grund fehlt bei " + b.id);
    if (b.passt) {
      for (const f of FELDER) if (leer(b[f])) throw new Error(`Feld ${f} fehlt bei ${b.id}`);
    }
    ergebnis.push({
      id: b.id,
      passt: b.passt,
      grund: String(b.grund ?? ""),
      zusammenfassung: String(b.zusammenfassung ?? ""),
      warum: String(b.warum ?? ""),
      preis: String(b.preis ?? ""),
      entwurf: String(b.entwurf ?? ""),
    });
  }
  return ergebnis;
}

/** claude aufrufen (Auftrag über stdin), Antwort lesen. */
export function bewerte(kandidaten, { claudeBin, zeitMs = 300000 }) {
  if (kandidaten.length === 0) return Promise.resolve([]);
  const auftrag = baueAuftrag(kandidaten);
  return new Promise((resolve, reject) => {
    const args = ["-p", "--safe-mode", "--model", "sonnet", "--tools", "", "--strict-mcp-config", "--output-format", "text"];
    const kind = spawn(claudeBin, args, { cwd: appDir, stdio: ["pipe", "pipe", "pipe"] });
    let aus = "", fehl = "", fertig = false;
    const ende = (fn, wert) => { if (!fertig) { fertig = true; clearTimeout(uhr); fn(wert); } };
    const letzte = () => fehl.slice(-300);
    const uhr = setTimeout(() => {
      kind.kill("SIGKILL");
      ende(reject, new Error(`Zeitüberschreitung nach ${zeitMs} ms: ${letzte()}`));
    }, zeitMs);
    kind.stdout.on("data", (d) => (aus += d));
    kind.stderr.on("data", (d) => (fehl += d));
    kind.on("error", (e) => ende(reject, new Error("claude nicht startbar: " + e.message)));
    kind.stdin.on("error", () => {}); // EPIPE ignorieren, Exit-Code entscheidet
    kind.on("close", (code) => {
      if (code !== 0) return ende(reject, new Error(`claude Exit ${code}: ${letzte()}`));
      try { ende(resolve, leseBewertung(aus, kandidaten)); } catch (e) { ende(reject, e); }
    });
    kind.stdin.end(auftrag);
  });
}
