// Config laden: config/config.json, sonst config.example.json.
// Relative Pfade (datenOrdner, lernpfadDatei) werden gegen den App-Ordner aufgelöst.
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const APP_ORDNER = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export function ladeConfig(pfad) {
  const datei = pfad
    ?? (existsSync(join(APP_ORDNER, 'config/config.json'))
      ? join(APP_ORDNER, 'config/config.json')
      : join(APP_ORDNER, 'config/config.example.json'));
  const c = JSON.parse(readFileSync(datei, 'utf8'));
  c.datenOrdner = resolve(APP_ORDNER, c.datenOrdner ?? 'daten');
  c.lernpfadDatei = resolve(APP_ORDNER, c.lernpfadDatei ?? 'daten/lernpfad.json');
  return c;
}
