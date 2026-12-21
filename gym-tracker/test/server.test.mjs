import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'training-'));
process.env.PORT = '8799'; process.env.TRAINING_DATEN = dir; process.env.TRAINING_CONFIG = path.join(dir, 'keine-config.json');
fs.mkdirSync(path.join(dir, 'config'));
const { server } = await import('../src/server.mjs');
await new Promise((r) => server.listen(8799, '127.0.0.1', r));
const base = 'http://127.0.0.1:8799';
test.after(() => server.close());

test('Startseite und Schrift werden ausgeliefert, mit CSP', async () => {
  const r = await fetch(base + '/');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-security-policy'), /youtube-nocookie/);
  assert.equal((await fetch(base + '/fonts/inter-latin-400-normal.woff2')).status, 200);
});
test('Pfad-Ausbruch wird abgewiesen', async () => {
  const r = await fetch(base + '/..%2fpackage.json');
  assert.equal(r.status, 404);
});
test('Fremder Host wird abgewiesen (DNS-Rebinding)', async () => {
  const code = await new Promise((resolve, reject) => {
    const q = http.request({ host: '127.0.0.1', port: 8799, path: '/api/state', headers: { host: 'evil.example:8799' } }, (r) => { r.resume(); resolve(r.statusCode); });
    q.on('error', reject); q.end();
  });
  assert.equal(code, 403);
});
test('GET liefert Startplan, PUT führt zusammen', async () => {
  const s = await (await fetch(base + '/api/state')).json();
  assert.equal(Object.keys(s.plan).length, 4);
  s.plan.u1[0].name = 'Test'; s.planTs.u1 = Date.now();
  const r = await fetch(base + '/api/state', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(s) });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).plan.u1[0].name, 'Test');
  const bad = await fetch(base + '/api/state', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: '{"x":1}' });
  assert.equal(bad.status, 400);
});
