import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readdirSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { oeffneDb } from '../src/db.mjs';
import { ladeLernpfad } from '../src/lernpfad.mjs';
import { ladeConfig } from '../src/config.mjs';
import { starteServer } from '../src/server.mjs';
import { erzeugeWorker, erzeugeSitzungen, raeumeAbschnitte, WORKER_SKRIPT } from '../src/sprache.mjs';

const lp = ladeLernpfad(new URL('../beispiel/lernpfad.example.json', import.meta.url).pathname);

// Fake-Worker als Node-Skript: Dateiinhalt = Text; "crash" beendet den Prozess, "fehler" meldet einen Fehler,
// "slow" antwortet verzögert. "gleichzeitig" zählt Aufträge, die zugleich im Worker sind (muss 1 bleiben).
const FAKE = `
const fs = require('fs'); const rl = require('readline').createInterface({ input: process.stdin });
let offen = 0;
rl.on('line', (z) => {
  const a = JSON.parse(z); offen++; const gleichzeitig = offen;
  const inhalt = fs.readFileSync(a.datei, 'utf8');
  if (inhalt === 'crash') process.exit(1);
  setTimeout(() => {
    offen--;
    if (inhalt === 'fehler') return console.log(JSON.stringify({ id: a.id, fehler: 'kaputt' }));
    console.log(JSON.stringify({ id: a.id, text: inhalt.replace(/^slow:/, '') + (inhalt.startsWith('g?') ? ' g=' + gleichzeitig : ''), sprache: a.sprache ?? (inhalt.includes('ru') ? 'ru' : 'de') }));
  }, inhalt.startsWith('slow:') ? 120 : 20);
});`;

function werkstatt() {
  const dir = mkdtempSync(join(tmpdir(), 'sprache-'));
  const skript = join(dir, 'fake.cjs');
  writeFileSync(skript, FAKE);
  let starts = 0;
  const w = erzeugeWorker({ timeoutMs: 5000, starte: () => { starts++; return spawn(process.execPath, [skript], { stdio: ['pipe', 'pipe', 'pipe'] }); } });
  const datei = (inhalt) => { const p = join(dir, `${Math.random().toString(36).slice(2)}.webm`); writeFileSync(p, inhalt); return p; };
  return { w, datei, starts: () => starts, dir };
}

test('Worker: lazy gestartet, Aufträge strikt seriell', async () => {
  const { w, datei, starts } = werkstatt();
  try {
    assert.equal(starts(), 0);
    const r = await Promise.all(['g?a', 'g?b', 'g?c'].map((t) => w.erkenne(datei(t))));
    assert.deepEqual(r.map((x) => x.text), ['g?a g=1', 'g?b g=1', 'g?c g=1']);
    assert.equal(starts(), 1);
  } finally { w.stop(); }
});

test('Worker: Absturz -> aktueller Auftrag schlägt fehl, nächster startet neu', async () => {
  const { w, datei, starts } = werkstatt();
  try {
    assert.equal((await w.erkenne(datei('eins'))).text, 'eins');
    await assert.rejects(w.erkenne(datei('crash')), /Worker beendet/);
    assert.equal((await w.erkenne(datei('zwei'))).text, 'zwei');
    assert.equal(starts(), 2);
    await assert.rejects(w.erkenne(datei('fehler')), /kaputt/);
    assert.equal((await w.erkenne(datei('drei'))).text, 'drei'); // nach Fehlermeldung läuft derselbe Worker weiter
    assert.equal(starts(), 2);
  } finally { w.stop(); }
});

test('Worker: Start schlägt fehl (kein Programm) -> Fehler, kein Hängen', async () => {
  const w = erzeugeWorker({ timeoutMs: 2000, starte: () => spawn('/gibt/es/nicht', [], { stdio: ['pipe', 'pipe', 'pipe'] }) });
  await assert.rejects(w.erkenne('/x.webm'));
  await assert.rejects(w.erkenne('/x.webm'));
});

test('Worker: Timeout beendet den Prozess und meldet Fehler', async () => {
  const { dir, datei } = werkstatt();
  const skript = join(dir, 'fake.cjs');
  const w = erzeugeWorker({ timeoutMs: 60, starte: () => spawn(process.execPath, [skript], { stdio: ['pipe', 'pipe', 'pipe'] }) });
  try { await assert.rejects(w.erkenne(datei('slow:x')), /Worker beendet/); } finally { w.stop(); }
});

test('Sitzungen: Text in Nummern-Reihenfolge, Ende wartet auf offene Teile, Sprache bleibt fest', async () => {
  const aufrufe = [];
  const erkenne = async (pfad, { sprache }) => {
    aufrufe.push(sprache);
    const t = pfad.replace('p:', '');
    await new Promise((ok) => setTimeout(ok, t === '1' ? 80 : 5));
    return { text: `t${t}`, sprache: 'ru' };
  };
  const s = erzeugeSitzungen({ erkenne });
  const datei = (n) => async () => ({ pfad: `p:${n}` });
  // Teil 1 kommt vor Teil 0 an und ist langsam; Teil 2 leer
  const p1 = s.teil('sitzung-1', 1, datei('1'));
  const p0 = s.teil('sitzung-1', 0, datei('0'));
  const p2 = s.teil('sitzung-1', 2, async () => null);
  const ende = s.ende('sitzung-1'); // vor Abschluss der Teile aufgerufen
  assert.deepEqual(await ende, { text: 't0 t1' });
  assert.equal(await p0, 't0'); assert.equal(await p1, 't1'); assert.equal(await p2, '');
  assert.equal(aufrufe[0], null); // erster Abschnitt ohne Hinweis
  assert.ok(aufrufe.slice(1).every((x) => x === 'ru')); // danach fest
  assert.equal(s.anzahl(), 0);
  await assert.rejects(s.ende('sitzung-1'), { status: 404 });
});

test('Sitzungen: Fehler -> 502 bei Teil und Ende; ungültige Eingaben; Doppelt -> 409; 10-min-Verfall', async () => {
  let t = 0;
  const s = erzeugeSitzungen({ erkenne: async (p) => { if (p === 'bad') throw new Error('x'); return { text: 'ok', sprache: 'de' }; }, jetzt: () => t });
  await assert.rejects(s.teil('sitzung-2', 0, async () => ({ pfad: 'bad' })), { status: 502 });
  await s.teil('sitzung-2', 1, async () => ({ pfad: 'gut' }));
  await assert.rejects(s.teil('sitzung-2', 1, async () => ({ pfad: 'gut' })), { status: 409 });
  assert.deepEqual(await s.ende('sitzung-2'), { text: 'ok', unvollstaendig: true }); // Teil 1 gelungen, Teil 0 nicht
  await assert.rejects(s.teil('../x', 0, async () => null), { status: 400 });
  await assert.rejects(s.teil('sitzung-3', -1, async () => null), { status: 400 });
  await s.teil('sitzung-4', 0, async () => ({ pfad: 'gut' }));
  t += 10 * 60_000 + 1;
  await assert.rejects(s.ende('sitzung-4'), { status: 404 }); // verworfen
  // nur leere Abschnitte -> 502
  await s.teil('sitzung-5', 0, async () => null);
  await assert.rejects(s.ende('sitzung-5'), { status: 502 });
});

test('Sitzungen: Datei wird nach der Erkennung gelöscht', async () => {
  let geloescht = 0;
  const s = erzeugeSitzungen({ erkenne: async () => ({ text: 'a', sprache: 'de' }) });
  await s.teil('sitzung-6', 0, async () => ({ pfad: 'x', loesche: () => { geloescht++; } }));
  assert.equal(geloescht, 1);
});

test('worker.py: py_compile und --selbsttest', () => {
  const python = process.env.LERN_TEST_PYTHON ?? 'python3';
  const c = spawnSync(python, ['-I', '-m', 'py_compile', WORKER_SKRIPT], { encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
  if (c.error) return; // kein Python vorhanden
  assert.equal(c.status, 0, c.stderr);
  const t = spawnSync(python, ['-I', WORKER_SKRIPT, '--selbsttest'], { encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
  assert.equal(t.status, 0, t.stderr);
  assert.match(t.stdout, /selbsttest ok/);
});

// Echter ffmpeg-Lauf mit dem Befehl aus worker.py: eine normale Aufnahme wird dekodiert, eine präparierte
// Datei (SDP-Inhalt mit Audio-Endung) darf keine Netzadresse öffnen. Ohne python3 oder ffmpeg: übersprungen.
test('worker.py: ffmpeg liest nur lokale Dateien (protocol_whitelist file)', (t) => {
  const python = process.env.LERN_TEST_PYTHON ?? 'python3';
  const dir = mkdtempSync(join(tmpdir(), 'lern-ffmpeg-'));
  const befehl = (datei) => {
    const code = 'import importlib.util, json, sys\n'
      + 's = importlib.util.spec_from_file_location("worker", sys.argv[1]); m = importlib.util.module_from_spec(s)\n'
      + 's.loader.exec_module(m); print(json.dumps(m.ffmpeg_befehl(sys.argv[2])))';
    const r = spawnSync(python, ['-I', '-c', code, WORKER_SKRIPT, datei], { encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
    return r.error ? null : (assert.equal(r.status, 0, r.stderr), JSON.parse(r.stdout));
  };
  const echt = join(dir, 'echt.wav');
  const erzeugt = spawnSync('ffmpeg', ['-nostdin', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.5', echt], { encoding: 'utf8' });
  const b = befehl(echt);
  if (!b || erzeugt.error) return t.skip('python3 oder ffmpeg nicht vorhanden');
  assert.equal(erzeugt.status, 0, erzeugt.stderr);

  const gut = spawnSync(b[0], b.slice(1), { encoding: 'buffer' });
  assert.equal(gut.status, 0, String(gut.stderr));
  assert.equal(gut.stdout.length, 0.5 * 16000 * 4); // 0,5 s, 16 kHz, mono, 32-Bit-Float

  const boese = join(dir, 'aufnahme.webm');
  writeFileSync(boese, 'v=0\no=- 0 0 IN IP4 127.0.0.1\ns=x\nc=IN IP4 127.0.0.1\nt=0 0\nm=audio 5004 RTP/AVP 0\n');
  const bb = befehl(boese);
  const schlecht = spawnSync(bb[0], bb.slice(1), { encoding: 'utf8', timeout: 20_000 });
  assert.notEqual(schlecht.status, 0);
  assert.match(schlecht.stderr, /Protocol 'rtp' not on whitelist 'file'!/);
  assert.equal(schlecht.stdout, '');
});

// ---------- HTTP ----------
async function mitServer(erkenne, fn) {
  const daten = mkdtempSync(join(tmpdir(), 'lern-'));
  const config = { ...ladeConfig(), port: 0, erlaubterLogin: '', datenOrdner: daten, whisperPython: '', whisperModell: '' };
  const s = await starteServer({ config, db: oeffneDb(':memory:'), lp, lauf: async () => ({}), erkenne, transkribiere: async () => 'alt' });
  try { await fn(`http://127.0.0.1:${s.port}`, daten); } finally { await s.stop(); }
}
const audio = (n, text) => Buffer.concat([Buffer.from(text), Buffer.alloc(2000, n)]);
const teil = (b, sitzung, nr, body, typ = 'audio/webm') => fetch(`${b}/api/sprache/teil?sitzung=${sitzung}&nr=${nr}`, { method: 'POST', headers: { 'content-type': typ }, body });
const ende = (b, sitzung) => fetch(`${b}/api/sprache/ende`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sitzung }) });

test('HTTP: teil liefert Text sofort, ende setzt zusammen, tmp-Dateien weg', () => mitServer(async (pfad) => {
  const inhalt = (await import('node:fs')).readFileSync(pfad, 'latin1').slice(0, 5).trim();
  return { text: inhalt, sprache: 'de' };
}, async (b, daten) => {
  const [r1, r0] = await Promise.all([teil(b, 'abcdefgh', 1, audio(1, 'zwei  ')), teil(b, 'abcdefgh', 0, audio(0, 'eins  '))]);
  assert.equal(r0.status, 200); assert.equal((await r0.json()).text, 'eins');
  assert.equal((await r1.json()).text, 'zwei');
  const rl = await teil(b, 'abcdefgh', 2, Buffer.from('zu klein')); // leer: ignoriert
  assert.equal((await rl.json()).text, '');
  const e = await ende(b, 'abcdefgh');
  assert.equal(e.status, 200);
  assert.deepEqual(await e.json(), { text: 'eins zwei' });
  assert.deepEqual(readdirSync(join(daten, 'tmp')), []);
}));

test('HTTP: Fehler -> 502, falscher Typ -> 415, unbekannte Sitzung -> 404, ungültige Nummer -> 400', () => mitServer(async () => { throw new Error('x'); }, async (b) => {
  assert.equal((await teil(b, 'abcdefgh', 0, audio(0, 'x'))).status, 502);
  assert.equal((await teil(b, 'abcdefgh', 1, audio(0, 'x'), 'text/plain')).status, 415);
  assert.equal((await teil(b, 'abcdefgh', 'x', audio(0, 'x'))).status, 400);
  assert.equal((await ende(b, 'abcdefgh')).status, 502);
  assert.equal((await ende(b, 'unbekannt1')).status, 404);
}));

test('HTTP: altes POST /api/sprache bleibt als Rückfall', () => mitServer(async () => ({ text: 'x' }), async (b) => {
  const r = await fetch(`${b}/api/sprache`, { method: 'POST', headers: { 'content-type': 'audio/webm' }, body: audio(1, 'a') });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).text, 'alt');
}));

test('Sitzungen: Sprache des ersten Ergebnisses geht an spätere Abschnitte', async () => {
  const gesehen = [];
  const s = erzeugeSitzungen({ erkenne: async (p, { sprache }) => { gesehen.push(sprache); return { text: 'a', sprache: 'de' }; } });
  await s.teil('sitzung-7', 0, async () => ({ pfad: 'x' }));
  await s.teil('sitzung-7', 1, async () => ({ pfad: 'y' }));
  assert.deepEqual(gesehen, [null, 'de']);
});

test('Start: Aufräumen von teil-* in tmp und Vorwärmen nur mit vorwaermen', async () => {
  const daten = mkdtempSync(join(tmpdir(), 'lern-'));
  const tmp = join(daten, 'tmp'); mkdirSync(tmp);
  writeFileSync(join(tmp, 'teil-1.webm'), 'x'); writeFileSync(join(tmp, 'andere.txt'), 'x');
  raeumeAbschnitte({ datenOrdner: daten });
  assert.deepEqual(readdirSync(tmp), ['andere.txt']);
  let gestartet = 0;
  const config = { ...ladeConfig(), port: 0, erlaubterLogin: '', datenOrdner: daten, whisperPython: process.execPath, whisperModell: 'x' };
  const s = await starteServer({ config, db: oeffneDb(':memory:'), lp, lauf: async () => ({}), transkribiere: async () => 'a' });
  await s.stop(); // ohne vorwaermen: kein Prozess (Test würde sonst hängen/fehlschlagen)
  assert.equal(gestartet, 0);
  const w = erzeugeWorker({ starte: () => { gestartet++; return spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { stdio: ['pipe', 'pipe', 'pipe'] }); } });
  w.waermeAuf(); assert.equal(gestartet, 1);
  w.stop();
});
