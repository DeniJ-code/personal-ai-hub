import test from 'node:test';
import assert from 'node:assert/strict';
import { oeffneDb } from '../src/db.mjs';
import { ladeLernpfad, alleLektionen } from '../src/lernpfad.mjs';
import { starteServer } from '../src/server.mjs';
import { ladeConfig } from '../src/config.mjs';

const lp = ladeLernpfad(new URL('../beispiel/lernpfad.example.json', import.meta.url).pathname);
const erste = alleLektionen(lp)[0];

async function mitServer(configZusatz, fn) {
  const config = { ...ladeConfig(), port: 0, startDatum: '2026-12-01', zielDatum: '2027-02-28', erlaubterLogin: '', ...configZusatz };
  const db = oeffneDb(':memory:');
  const s = await starteServer({ config, db, lp });
  const basis = `http://127.0.0.1:${s.port}`;
  try { await fn(basis, db); } finally { await s.stop(); }
}

test('Status ohne Fortschritt', () => mitServer({}, async (b) => {
  const s = await (await fetch(b + '/api/status')).json();
  assert.equal(s.xp, 0);
  assert.equal(s.rang.name, 'Trainee');
  assert.equal(s.aktuell.lektionId, erste.id);
  assert.equal(s.kapitel.length, lp.kapitel.length);
  assert.equal(typeof s.tempo, 'number');
  assert.deepEqual(s.wiederholungFaellig, []);
}));

test('erledigt ist idempotent (20 XP einmal)', () => mitServer({}, async (b) => {
  for (let i = 0; i < 2; i++) {
    const r = await fetch(`${b}/api/lektion/${erste.id}/erledigt`, { method: 'POST' });
    assert.equal(r.status, 200);
  }
  const s = await (await fetch(b + '/api/status')).json();
  assert.equal(s.xp, 20);
  assert.equal(s.serie.tage, 1);
  assert.notEqual(s.aktuell.lektionId, erste.id);
}));

test('unbekannte Lektion: 404', () => mitServer({}, async (b) => {
  const r = await fetch(`${b}/api/lektion/gibt-es-nicht/erledigt`, { method: 'POST' });
  assert.equal(r.status, 404);
}));

test('falscher Login-Header: 403, richtiger: 200', () => mitServer({ erlaubterLogin: 'a@b.c' }, async (b) => {
  assert.equal((await fetch(b + '/api/status')).status, 403);
  assert.equal((await fetch(b + '/api/status', { headers: { 'Tailscale-User-Login': 'x@y.z' } })).status, 403);
  assert.equal((await fetch(b + '/api/status', { headers: { 'Tailscale-User-Login': 'a@b.c' } })).status, 200);
}));

test('tempoAnzeigen:false -> tempo null', () => mitServer({ zeitzone: 'UTC' }, async (b) => {
  const put = await fetch(b + '/api/einstellungen', {
    method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tempoAnzeigen: false, thema: 'nacht' }),
  });
  assert.equal(put.status, 200);
  const e = await (await fetch(b + '/api/einstellungen')).json();
  assert.deepEqual(e, { tempoAnzeigen: false, thema: 'nacht', zeitzone: 'UTC' });
  const s = await (await fetch(b + '/api/status')).json();
  assert.equal(s.tempo, null);
  const bad = await fetch(b + '/api/einstellungen', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ thema: 'lila' }) });
  assert.equal(bad.status, 400);
}));

test('statische Seiten und /vendor-Fallback', () => mitServer({}, async (b) => {
  const r = await fetch(b + '/');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /text\/html/);
  assert.equal((await fetch(b + '/vendor/gibts/nicht.css')).status, 404);
  assert.equal((await fetch(b + '/css/..%2f..%2fpackage.json')).status, 404);
}));

test('erlaubterLogin leer: Tailscale-Login wird einmal geloggt, Seite bleibt offen', () => mitServer({}, async (b) => {
  const zeilen = [];
  const orig = console.error;
  console.error = (...a) => zeilen.push(a.join(' '));
  try {
    for (let i = 0; i < 2; i++) {
      const r = await fetch(b + '/', { headers: { 'tailscale-user-login': 'user@example.com' } });
      assert.equal(r.status, 200);
    }
  } finally { console.error = orig; }
  const treffer = zeilen.filter((z) => z.includes('Tailscale-Login gesehen: user@example.com'));
  assert.equal(treffer.length, 1);
  assert.ok(treffer[0].includes('erlaubterLogin'));
}));
