import fs from 'node:fs';
import path from 'node:path';
import { emptyState, normalize, merge, addVideos } from '../public/shared.js';

// Zeitstempel für Dateinamen: "2030-01-02T03-04-05-678Z" (UTC, ohne Doppelpunkte)
const stempel = (datum) => datum.toISOString().replace(/[:.]/g, '-');

// Eine beschädigte state.json wird nie stillschweigend durch den Startplan ersetzt: Sie wird als
// state.defekt-<Zeitstempel>.json zur Seite gelegt (umbenannt, nicht kopiert), samt der letzten Sicherung
// (state.json.bak → state.defekt-<Zeitstempel>.bak.json). persist() schreibt nur state.json, .bak und .tmp
// und fasst diese Kopien nie an. Rückgabe: der Name der Kopie.
function sichereDefekte(file, jetzt) {
  const dir = path.dirname(file);
  let basis = `state.defekt-${stempel(jetzt())}`;
  const belegt = (b) => fs.existsSync(path.join(dir, `${b}.json`)) || fs.existsSync(path.join(dir, `${b}.bak.json`));
  for (let n = 2; belegt(basis); n++) basis = `state.defekt-${stempel(jetzt())}-${n}`;
  fs.renameSync(file, path.join(dir, `${basis}.json`));
  let bak = null;
  if (fs.existsSync(file + '.bak')) {
    bak = `${basis}.bak.json`;
    fs.copyFileSync(file + '.bak', path.join(dir, bak), fs.constants.COPYFILE_EXCL);
  }
  return { kopie: `${basis}.json`, bak };
}

// opts (für Tests): log (eine Zeile je Meldung, Standard console.error), jetzt (Uhr für den Zeitstempel)
export function openStore(dir, { log = console.error, jetzt = () => new Date() } = {}) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, 'state.json');
  let state = emptyState();
  if (fs.existsSync(file)) {
    let n = null;
    let grund = 'kein gültiger Zustand (Plan fehlt)';
    try {
      n = normalize(JSON.parse(fs.readFileSync(file, 'utf8')));
    } catch (e) {
      grund = `kein gültiges JSON (${String(e.message).replace(/\s+/g, ' ').slice(0, 80)})`;
    }
    if (n) {
      state = n;
    } else {
      const { kopie, bak } = sichereDefekte(file, jetzt);
      log(`Speicher: ${file} ist beschädigt: ${grund}. Aufbewahrt als ${kopie}${bak ? `, letzte Sicherung als ${bak}` : ''}. Start mit dem leeren Startplan.`);
    }
  }
  const nachtragen = addVideos(state);
  function persist() {
    if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bak');
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(state), { mode: 0o600 });
    fs.renameSync(tmp, file);
  }
  if (nachtragen && fs.existsSync(file)) persist();
  return {
    get: () => state,
    put(incoming) {
      const n = normalize(incoming);
      if (!n) return null;
      state = merge(n, state);
      persist();
      return state;
    }
  };
}
