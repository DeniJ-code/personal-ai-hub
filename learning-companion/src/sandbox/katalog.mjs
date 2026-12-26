// Aufgaben-Katalog der Sandbox: sandbox/katalog/<id>/{aufgabe.json,setup.sh,check.sh}
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { APP_ORDNER } from '../config.mjs';

export const KATALOG_ORDNER = join(APP_ORDNER, 'sandbox', 'katalog');
export const KATALOG_SKILLS = ['git', 'linux'];

const istText = (x) => typeof x === 'string' && x.trim().length > 0;

// Wirft bei ungültiger aufgabe.json
export function pruefeAufgabeJson(a, ordnerName) {
  if (!a || typeof a !== 'object') throw new Error(`${ordnerName}: kein Objekt`);
  for (const f of ['id', 'skill', 'titel', 'beschreibung', 'hinweis']) {
    if (!istText(a[f])) throw new Error(`${ordnerName}: Feld ${f} fehlt`);
  }
  if (a.id !== ordnerName) throw new Error(`${ordnerName}: id passt nicht zum Ordner`);
  if (!/^[a-z0-9-]+$/.test(a.id)) throw new Error(`${ordnerName}: ungültige id`);
  if (!Array.isArray(a.punkte) || a.punkte.length === 0 || !a.punkte.every(istText)) throw new Error(`${ordnerName}: punkte ungültig`);
  return a;
}

// Lädt alle Aufgaben; ein kaputter Ordner bricht nicht alles ab (wird übersprungen, onFehler meldet ihn).
export function ladeKatalog(ordner = KATALOG_ORDNER, onFehler = () => {}) {
  const out = [];
  let namen = [];
  try { namen = readdirSync(ordner, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort(); } catch { return out; }
  for (const name of namen) {
    try {
      const a = pruefeAufgabeJson(JSON.parse(readFileSync(join(ordner, name, 'aufgabe.json'), 'utf8')), name);
      for (const s of ['setup.sh', 'check.sh']) if (!existsSync(join(ordner, name, s))) throw new Error(`${name}: ${s} fehlt`);
      out.push({
        id: a.id, skill: a.skill, umgebung: istText(a.umgebung) ? a.umgebung : a.id,
        titel: a.titel, beschreibung: a.beschreibung, punkte: a.punkte, hinweis: a.hinweis,
        startwert: istText(a.startwert) ? a.startwert : null,
        setup: readFileSync(join(ordner, name, 'setup.sh'), 'utf8'),
        check: readFileSync(join(ordner, name, 'check.sh'), 'utf8'),
      });
    } catch (e) { onFehler(e); }
  }
  return out;
}

// check.sh-Ausgabe: je Zeile "OK <Text>" oder "FAIL <Text>"; alles andere wird ignoriert.
export function parseCheckAusgabe(text) {
  const punkte = [];
  for (const z of String(text ?? '').split('\n')) {
    const m = /^(OK|FAIL)\s+(.+?)\s*$/.exec(z.replace(/\r$/, ''));
    if (m) punkte.push({ text: m[2], ok: m[1] === 'OK' });
  }
  return { ok: punkte.length > 0 && punkte.every((p) => p.ok), punkte };
}
