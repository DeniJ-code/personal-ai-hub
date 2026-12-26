// Die Zeitzone ist eine Einstellung ("zeitzone" in der Config), kein fester Wert im Code.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, writeFileSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ladeConfig, APP_ORDNER } from '../src/config.mjs';
import { oeffneDb } from '../src/db.mjs';
import { ladeLernpfad } from '../src/lernpfad.mjs';
import { baueStatus } from '../src/api/status.mjs';
import { starteServer } from '../src/server.mjs';
import { starteLauf } from '../src/assistent/lauf.mjs';

const lp = ladeLernpfad(join(APP_ORDNER, 'beispiel/lernpfad.example.json'));
const BASIS = { port: 0, erlaubterLogin: '', startDatum: '2026-12-01', zielDatum: '2027-02-28' };

test('ladeConfig: Beispiel und fehlender Schlüssel → UTC, gesetzte Zone bleibt, ungültige Zone → Fehler', () => {
  assert.equal(ladeConfig(join(APP_ORDNER, 'config/config.example.json')).zeitzone, 'UTC');
  const dir = mkdtempSync(join(tmpdir(), 'lern-zone-'));
  const schreibe = (inhalt) => { const p = join(dir, 'config.json'); writeFileSync(p, JSON.stringify(inhalt)); return p; };
  assert.equal(ladeConfig(schreibe({ port: 1 })).zeitzone, 'UTC');
  assert.equal(ladeConfig(schreibe({ port: 1, zeitzone: 'Asia/Tokyo' })).zeitzone, 'Asia/Tokyo');
  assert.throws(() => ladeConfig(schreibe({ port: 1, zeitzone: 'Mond/Krater' })), /zeitzone "Mond\/Krater" ist keine gültige IANA-Zeitzone/);
});

test('Status: dieselben Daten ergeben je nach Zeitzone eine andere Serie', () => {
  const db = oeffneDb(':memory:');
  db.prepare('INSERT INTO xp (zeit, art, punkte, bezug) VALUES (?, ?, ?, ?)').run('2026-12-08T23:30:00Z', 'lektion', 20, 'x');
  const jetzt = new Date('2026-12-10T12:00:00Z');
  // UTC: aktiv am 08., der 09. fehlt → Serie gerissen
  assert.equal(baueStatus({ config: { ...BASIS, zeitzone: 'UTC' }, db, lp, jetzt }).serie.tage, 0);
  assert.equal(baueStatus({ config: { ...BASIS }, db, lp, jetzt }).serie.tage, 0); // ohne Angabe wie UTC
  // UTC+9: derselbe Eintrag liegt am 09., heute (10.) ist noch offen → Serie 1
  assert.equal(baueStatus({ config: { ...BASIS, zeitzone: 'Asia/Tokyo' }, db, lp, jetzt }).serie.tage, 1);
});

test('GET /api/einstellungen liefert die Zeitzone der Config an den Browser', async () => {
  const s = await starteServer({ config: { ...ladeConfig(), ...BASIS, zeitzone: 'Asia/Tokyo' }, db: oeffneDb(':memory:'), lp });
  try {
    const e = await (await fetch(`http://127.0.0.1:${s.port}/api/einstellungen`)).json();
    assert.equal(e.zeitzone, 'Asia/Tokyo');
  } finally { await s.stop(); }
});

test('starteLauf: TZ des Laufs ist die Zeitzone der Config, ohne Angabe UTC', async () => {
  const tz = async (opts) => {
    let env;
    await starteLauf({ text: 'x', ...opts, spawnFn: (bin, args, o) => {
      env = o.env;
      const k = new EventEmitter(); k.stdout = new EventEmitter(); k.stderr = new EventEmitter(); k.kill = () => {};
      setImmediate(() => k.emit('close', 1));
      return k;
    } });
    return env.TZ;
  };
  assert.equal(await tz({}), 'UTC');
  assert.equal(await tz({ zeitzone: 'Asia/Tokyo' }), 'Asia/Tokyo');
});

// Wächter: im Code (Server, Browser, Dienst-Datei) steht keine feste Zeitzone außer UTC
test('Quelltext: keine fest eingetragene Zeitzone', () => {
  const alle = (ordner) => readdirSync(join(APP_ORDNER, ordner), { withFileTypes: true }).flatMap((e) => (
    e.isDirectory() ? alle(join(ordner, e.name)) : /\.(mjs|js|html)$/.test(e.name) ? [join(ordner, e.name)] : []));
  const dateien = [...alle('src'), ...alle('public')];
  assert.ok(dateien.length > 30);
  for (const d of dateien) {
    const fest = [...readFileSync(join(APP_ORDNER, d), 'utf8').matchAll(/\b(?:timeZone|TZ)\s*[:=]\s*["']([^"']+)["']/g)].map((m) => m[1]).filter((z) => z !== 'UTC');
    assert.deepEqual(fest, [], d);
  }
  assert.match(readFileSync(join(APP_ORDNER, 'deploy/lern-assistent.service'), 'utf8'), /^Environment=TZ=UTC$/m);
});
