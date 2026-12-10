import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, isAbsolute } from 'node:path';
import { oeffneDb } from '../src/db.mjs';
import { ladeConfig, APP_ORDNER } from '../src/config.mjs';

const ERWARTET = [
  'lektion_status', 'xp', 'chats', 'nachrichten', 'gedaechtnis', 'materialien',
  'wiederholungen', 'geschenke', 'trophaeen', 'sandbox_aufgaben', 'konspekte', 'einstellungen',
];

test('oeffneDb legt alle Tabellen an und ist idempotent', () => {
  const datei = join(mkdtempSync(join(tmpdir(), 'lern-')), 'lern.db');
  oeffneDb(datei).close();
  const db = oeffneDb(datei);
  const namen = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
    .all().map((r) => r.name).sort();
  assert.deepEqual(namen, [...ERWARTET].sort());
  assert.throws(() => db.prepare("INSERT INTO chats(art, erstellt, aktualisiert) VALUES ('x','a','b')").run());
  db.close();
});

test('ladeConfig liest Example und macht Pfade absolut', () => {
  const c = ladeConfig(join(APP_ORDNER, 'config/config.example.json'));
  assert.equal(c.port, 8740);
  assert.ok(isAbsolute(c.datenOrdner));
  assert.ok(isAbsolute(c.lernpfadDatei));
});
