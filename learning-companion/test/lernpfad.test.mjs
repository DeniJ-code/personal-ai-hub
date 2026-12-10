import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ladeLernpfad, alleLektionen, findeLektion } from '../src/lernpfad.mjs';
import { APP_ORDNER } from '../src/config.mjs';

const BEISPIEL = join(APP_ORDNER, 'beispiel/lernpfad.example.json');

function schreibeVariante(aendere) {
  const lp = JSON.parse(readFileSync(BEISPIEL, 'utf8'));
  aendere(lp);
  const datei = join(mkdtempSync(join(tmpdir(), 'lp-')), 'lp.json');
  writeFileSync(datei, JSON.stringify(lp));
  return datei;
}

test('Beispiel lädt, Lektionen und Suche funktionieren', () => {
  const lp = ladeLernpfad(BEISPIEL);
  assert.equal(lp.kapitel.length, 2);
  const alle = alleLektionen(lp);
  assert.equal(alle.length, 5);
  assert.equal(findeLektion(lp, 'k2-python-2').stunden, 20);
  assert.equal(findeLektion(lp, 'gibt-es-nicht'), undefined);
});

test('doppelte Lektion-ID nennt die ID', () => {
  const datei = schreibeVariante((lp) => { lp.kapitel[1].lektionen[0].id = 'k1-shell-1'; });
  assert.throws(() => ladeLernpfad(datei), /k1-shell-1/);
});

test('unbekannter Skill wirft', () => {
  const datei = schreibeVariante((lp) => { lp.kapitel[0].lektionen[0].skill = 'magie'; });
  assert.throws(() => ladeLernpfad(datei), /magie/);
});

test('stunden muss > 0 sein', () => {
  const datei = schreibeVariante((lp) => { lp.kapitel[0].lektionen[0].stunden = 0; });
  assert.throws(() => ladeLernpfad(datei), /stunden/);
});
