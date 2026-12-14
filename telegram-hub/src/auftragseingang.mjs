// Aufträge von außen (seit 25.11.2026): Ein Terminal (z. B. die Admin-Sitzung) ruft `bin/auftrag <topic> "<Auftrag>"` auf.
// Das legt eine Datei in auftraege/ ab; der Bot holt sie im Takt (30 s) ab und gibt den Auftrag an das Topic
// weiter, genau wie eine Weitergabe aus der 🧭 Zentrale. So ändert die Admin-Sitzung nichts selbst in fremden Ordnern,
// sondern das zuständige Topic macht es. Sonderfall: Datei „neustart“ → Bot beendet sich, systemd startet ihn neu.
// Schutz: Ordner und Dateien müssen dem Bot-Benutzer gehören, Ordner ohne Rechte für andere (700).
import { readdirSync, readFileSync, unlinkSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";
import { APP, ueberblick } from "./zentrale.mjs";
import { weitergeben, ZIELE, status } from "./claude-lauf.mjs";

export const ORDNER = join(APP, "auftraege");
const log = (...a) => console.log(new Date().toISOString(), ...a);
let gewarnt = false;

function ordnerSicher() {
  let st;
  try { st = statSync(ORDNER); } catch { return false; }
  const ok = st.isDirectory() && st.uid === process.getuid() && (st.mode & 0o077) === 0;
  if (!ok && !gewarnt) { log("auftraege/ ist nicht sicher (Besitzer/Rechte), wird ignoriert"); gewarnt = true; }
  return ok;
}

// vom Bot-Takt alle 30 s aufgerufen
export async function pruefeAuftraege() {
  if (!ordnerSicher()) return;
  for (const name of readdirSync(ORDNER).sort()) {
    if (!name.endsWith(".json")) continue; // .tmp und „neustart“ nicht hier
    const pfad = join(ORDNER, name);
    let a = null;
    try {
      const st = statSync(pfad);
      if (!st.isFile() || st.uid !== process.getuid()) continue;
      a = JSON.parse(readFileSync(pfad, "utf8"));
    } catch (e) {
      log("Auftrag unlesbar", name, e.message);
    }
    try { unlinkSync(pfad); } catch { /* schon weg */ }
    if (!a) continue;
    const ziel = String(a.ziel || "").toLowerCase();
    const text = String(a.auftrag || "").trim().slice(0, 3500);
    if (!ZIELE.includes(ziel) || !text) {
      log("Auftrag verworfen (Ziel nicht erlaubt oder leer)", ziel);
      await ueberblick(null, `Auftrag von außen verworfen (Ziel „${ziel}“)`, { fehler: true });
      continue;
    }
    // Optional: Ordner, die das Topic für diesen Auftrag zusätzlich LESEN darf (--add-dir).
    // Nur absolute, existierende Ordner unter /srv/.
    const lesen = [].concat(a.lesen || []).map(String).filter((o) => {
      try { return /^\/srv\/[^.]/.test(o) && !o.includes("..") && statSync(o).isDirectory(); } catch { return false; }
    }).slice(0, 5);
    // --warten: Ergebnis als Datei in auftraege/ergebnisse/<id>.txt (bin/auftrag gibt es aus)
    const id = String(a.antwort || "");
    const rueck = /^[0-9a-z-]{1,40}$/.test(id) ? { datei: join(ORDNER, "ergebnisse", `${id}.txt`) } : null;
    await weitergeben({ ziel, auftrag: text, lesen, rueck }, "🗂️ Terminal");
  }
}

// Neustart nur, wenn gerade kein Claude-Lauf aktiv ist oder wartet
export function neustartFaellig() {
  if (!ordnerSicher() || !existsSync(join(ORDNER, "neustart"))) return false;
  const s = status();
  return s.laufend === 0 && s.wartend === 0;
}
export function neustartQuittieren() {
  try { unlinkSync(join(ORDNER, "neustart")); } catch { /* egal */ }
}
