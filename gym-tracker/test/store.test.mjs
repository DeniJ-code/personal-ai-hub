// Speicher: eine beschädigte Zustandsdatei wird nie stillschweigend durch den Startplan ersetzt.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openStore } from '../src/store.mjs';

const KOPIE = /^state\.defekt-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z\.json$/;
const KOPIE_BAK = /^state\.defekt-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z\.bak\.json$/;

function ordner(inhalt, bak) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'training-store-'));
  if (inhalt !== undefined) fs.writeFileSync(path.join(dir, 'state.json'), inhalt);
  if (bak !== undefined) fs.writeFileSync(path.join(dir, 'state.json.bak'), bak);
  return dir;
}
const lies = (dir, name) => fs.readFileSync(path.join(dir, name), 'utf8');
const kopien = (dir, muster) => fs.readdirSync(dir).filter((n) => muster.test(n));

// zwei Schreibvorgänge: der erste legt state.json neu an, der zweite überschreibt state.json.bak
function schreibeZweimal(store) {
  for (const name of ['Eins', 'Zwei']) {
    const s = structuredClone(store.get());
    s.plan.u1[0].name = name; s.planTs.u1 = Date.now() + 1000;
    assert.ok(store.put(s), 'put muss gelingen');
  }
  assert.equal(store.get().plan.u1[0].name, 'Zwei');
}

for (const [fall, inhalt, grund] of [
  ['gültiges JSON, aber kein Zustand', '{"x":1,"wichtig":"meine Daten"}', /kein gültiger Zustand/],
  ['kein gültiges JSON', '{"plan": {"u1": [ABGESCHNITTEN', /kein gültiges JSON/],
]) {
  test(`beschädigte Datei (${fall}): Kopie mit Zeitstempel, eine Meldung, Kopie überlebt weitere Schreibvorgänge`, () => {
    const dir = ordner(inhalt);
    const meldungen = [];
    const store = openStore(dir, { log: (m) => meldungen.push(m), jetzt: () => new Date('2030-01-02T03:04:05.678Z') });

    assert.deepEqual(kopien(dir, KOPIE), ['state.defekt-2030-01-02T03-04-05-678Z.json']);
    assert.equal(lies(dir, 'state.defekt-2030-01-02T03-04-05-678Z.json'), inhalt);
    assert.equal(meldungen.length, 1);
    assert.match(meldungen[0], grund);
    assert.match(meldungen[0], /state\.defekt-2030-01-02T03-04-05-678Z\.json/);
    assert.ok(!meldungen[0].includes('\n'), 'eine Zeile');
    assert.equal(Object.keys(store.get().plan).length, 4); // Startplan

    schreibeZweimal(store);
    assert.equal(lies(dir, 'state.defekt-2030-01-02T03-04-05-678Z.json'), inhalt);
    assert.equal(JSON.parse(lies(dir, 'state.json')).plan.u1[0].name, 'Zwei');
    assert.equal(JSON.parse(lies(dir, 'state.json.bak')).plan.u1[0].name, 'Eins');

    // Neustart mit der neuen, gesunden Datei: keine weitere Kopie, keine Meldung, Daten bleiben
    const wieder = openStore(dir, { log: (m) => meldungen.push(m) });
    assert.equal(wieder.get().plan.u1[0].name, 'Zwei');
    assert.equal(kopien(dir, KOPIE).length, 1);
    assert.equal(meldungen.length, 1);
  });
}

test('beschädigte Datei: die letzte Sicherung (.bak) wird mit aufbewahrt', () => {
  const gut = ordner();
  const s0 = openStore(gut, { log: () => {} });
  schreibeZweimal(s0);
  const sicherung = lies(gut, 'state.json.bak');

  const dir = ordner('kaputt', sicherung);
  const meldungen = [];
  const store = openStore(dir, { log: (m) => meldungen.push(m), jetzt: () => new Date('2030-01-02T03:04:05.678Z') });
  schreibeZweimal(store);
  assert.deepEqual(kopien(dir, KOPIE_BAK), ['state.defekt-2030-01-02T03-04-05-678Z.bak.json']);
  assert.equal(lies(dir, 'state.defekt-2030-01-02T03-04-05-678Z.bak.json'), sicherung);
  assert.equal(lies(dir, 'state.defekt-2030-01-02T03-04-05-678Z.json'), 'kaputt');
  assert.match(meldungen[0], /state\.defekt-2030-01-02T03-04-05-678Z\.bak\.json/);
});

test('zweimal im selben Augenblick beschädigt: die frühere Kopie wird nicht überschrieben', () => {
  const dir = ordner('erste kaputte Datei');
  const opt = { log: () => {}, jetzt: () => new Date('2030-01-02T03:04:05.678Z') };
  openStore(dir, opt);
  fs.writeFileSync(path.join(dir, 'state.json'), 'zweite kaputte Datei');
  openStore(dir, opt);
  const inhalte = kopien(dir, /^state\.defekt-/).map((n) => lies(dir, n)).sort();
  assert.deepEqual(inhalte, ['erste kaputte Datei', 'zweite kaputte Datei']);
});

test('gesunde Datei und fehlende Datei: keine Kopie, keine Meldung', () => {
  const meldungen = [];
  const dir = ordner();
  const store = openStore(dir, { log: (m) => meldungen.push(m) });
  schreibeZweimal(store);
  const wieder = openStore(dir, { log: (m) => meldungen.push(m) });
  assert.equal(wieder.get().plan.u1[0].name, 'Zwei');
  assert.deepEqual(fs.readdirSync(dir).sort(), ['state.json', 'state.json.bak']);
  assert.deepEqual(meldungen, []);
});
