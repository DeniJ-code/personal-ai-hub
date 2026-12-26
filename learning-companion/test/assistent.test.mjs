import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { spawn } from 'node:child_process';
import { mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { trenneAuswertung } from '../src/assistent/auswertung.mjs';
import { systemPrompt, kontextPrompt } from '../src/assistent/prompt.mjs';
import { claudeArgumente, starteLauf } from '../src/assistent/lauf.mjs';

const BLOCK = '```lern-auswertung\n{"kontrolle":{"gestellt":2,"richtig":1},"tagebuch":"Git","luecken":["rebase"]}\n```';

test('trenneAuswertung: gültiger Block', () => {
  const r = trenneAuswertung(`Ответ.\n\n${BLOCK}\n`);
  assert.equal(r.sichtbar, 'Ответ.');
  assert.deepEqual(r.auswertung, { kontrolle: { gestellt: 2, richtig: 1 }, tagebuch: 'Git', luecken: ['rebase'] });
});

test('trenneAuswertung: kontrolle null erlaubt', () => {
  const r = trenneAuswertung('Привет\n```lern-auswertung\n{"kontrolle":null,"tagebuch":"x","luecken":[]}\n```');
  assert.equal(r.auswertung.kontrolle, null);
});

test('trenneAuswertung: kaputtes JSON oder fehlender Block → null, Text unverändert', () => {
  const kaputt = 'Text\n```lern-auswertung\n{nicht json\n```';
  assert.deepEqual(trenneAuswertung(kaputt), { sichtbar: kaputt, auswertung: null });
  assert.deepEqual(trenneAuswertung('nur Text'), { sichtbar: 'nur Text', auswertung: null });
});

test('systemPrompt: russisch, Endblock, kein Druck', () => {
  const p = systemPrompt();
  assert.match(p, /lern-auswertung/);
  assert.match(p, /в двух предложениях/);
  assert.match(p, /mermaid/);
  assert.match(p, /Запрещено: упоминать сроки/);
});

test('kontextPrompt: Lektion und frei', () => {
  const l = kontextPrompt({ art: 'lektion', lektion: { titel: 'Git – Grundlagen', skill: 'git', links: [{ titel: 'Intro', url: 'https://x' }] },
    gedaechtnis: [{ art: 'luecke', text: 'rebase' }], materialien: [{ name: 'a.pdf', pfad: '/tmp/a.pdf' }] });
  assert.match(l, /Git – Grundlagen/); assert.match(l, /rebase/); assert.match(l, /a\.pdf/);
  assert.match(kontextPrompt({ art: 'frei' }), /свободный чат/);
});

test('claudeArgumente: genau die Referenz-Flags', () => {
  const a = claudeArgumente({ text: 'Привет', modell: 'sonnet', aufwand: 'medium', obsidianOrdner: '/v/Prog', systemPrompt: 'SP' });
  const wert = (f) => a[a.indexOf(f) + 1];
  assert.equal(a[0], '-p');
  assert.deepEqual(a.slice(-2), ['--', 'Привет']);
  for (const f of ['--safe-mode', '--strict-mcp-config', '--disable-slash-commands']) assert.ok(a.includes(f), f);
  assert.equal(wert('--tools'), 'Read,Grep,Glob');
  assert.ok(!a.includes('--no-session-persistence'));
  assert.equal(wert('--output-format'), 'stream-json');
  for (const f of ['--verbose', '--include-partial-messages']) assert.ok(a.includes(f), f);
  assert.equal(wert('--model'), 'sonnet');
  assert.equal(wert('--effort'), 'medium');
  assert.equal(wert('--allowedTools'), 'Read,Grep,Glob');
  assert.equal(wert('--disallowedTools'), 'Bash,Write,Edit,MultiEdit,NotebookEdit,WebFetch');
  assert.equal(wert('--add-dir'), '/v/Prog');
  assert.equal(wert('--append-system-prompt'), 'SP');
  assert.ok(!a.includes('--resume'));
  assert.ok(!wert('--allowedTools').includes('Bash'));
  assert.deepEqual([...a].filter((x) => x.startsWith('--') && x !== '--').sort(),
    ['--add-dir', '--allowedTools', '--append-system-prompt', '--disable-slash-commands', '--disallowedTools', '--effort', '--include-partial-messages', '--model', '--output-format', '--safe-mode', '--strict-mcp-config', '--tools', '--verbose']);
  const r = claudeArgumente({ text: 'x', sessionId: 's1' });
  assert.equal(r[r.indexOf('--resume') + 1], 's1');
  assert.deepEqual(r.slice(-2), ['--', 'x']);
});

test('claudeArgumente: Textlauf ohne Werkzeuge, Nachricht mit "-" bleibt Text hinter --', () => {
  const a = claudeArgumente({ text: '- пункт один\n- пункт два', werkzeuge: '' });
  assert.equal(a[a.indexOf('--tools') + 1], '');
  assert.equal(a.at(-2), '--');
  assert.equal(a.at(-1), '- пункт один\n- пункт два');
  assert.equal(a.filter((x) => x === '--').length, 1);
});

// Fake-Prozess
function fake({ stdout = [], stderr = '', code = 0, haengt = false }) {
  return () => {
    const k = new EventEmitter();
    k.stdout = new EventEmitter(); k.stderr = new EventEmitter();
    k.kill = () => setImmediate(() => k.emit('close', null));
    setImmediate(() => {
      for (const z of stdout) k.stdout.emit('data', z + '\n');
      if (stderr) k.stderr.emit('data', stderr);
      if (!haengt) k.emit('close', code);
    });
    return k;
  };
}
const delta = (t) => JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: t } } });

test('starteLauf: Erfolg, Deltas, sessionId', async () => {
  const teile = [];
  const r = await starteLauf({ text: 'x', spawnFn: fake({ stdout: [delta('При'), delta('вет'),
    JSON.stringify({ type: 'result', is_error: false, result: 'Привет', session_id: 'S9' })] }) }, (c) => teile.push(c));
  assert.deepEqual(r, { text: 'Привет', sessionId: 'S9', fehler: null });
  assert.deepEqual(teile, ['При', 'вет']);
});

test('starteLauf: Exit 1 + Failed to authenticate → fehler, text leer', async () => {
  const r = await starteLauf({ text: 'x', spawnFn: fake({ code: 1, stderr: 'Failed to authenticate' }) });
  assert.equal(r.text, '');
  assert.match(r.fehler, /Failed to authenticate/);
});

test('starteLauf: result mit is_error → fehler, text leer', async () => {
  const r = await starteLauf({ text: 'x', spawnFn: fake({ stdout: [JSON.stringify({ type: 'result', is_error: true, result: 'API Error', session_id: 'S' })], code: 0 }) });
  assert.equal(r.text, ''); assert.equal(r.fehler, 'API Error');
});

test('starteLauf: Timeout', async () => {
  const r = await starteLauf({ text: 'x', timeoutMs: 20, spawnFn: fake({ haengt: true, stdout: [delta('halb')] }) });
  assert.equal(r.fehler, 'timeout'); assert.equal(r.text, '');
});

test('starteLauf: env ohne API-Schlüssel', async () => {
  process.env.ANTHROPIC_API_KEY = 'geheim';
  let env;
  await starteLauf({ text: 'x', spawnFn: (b, a, o) => { env = o.env; return fake({ code: 1 })(); } });
  delete process.env.ANTHROPIC_API_KEY;
  assert.equal(env.ANTHROPIC_API_KEY, undefined);
});

test('trenneAuswertung: CRLF/Leerraum nach Block, Text nach Block, Block mitten im Text', () => {
  const b = '```lern-auswertung\r\n{"kontrolle":null,"tagebuch":"x","luecken":[]}\r\n```';
  assert.equal(trenneAuswertung(`A\r\n${b}\r\n  \r\n`).sichtbar, 'A');
  const nach = trenneAuswertung(`A\n\n${b}\n\nУдачи!`);
  assert.equal(nach.sichtbar, 'A\n\n\n\nУдачи!'.replace(/\n\n\n\n/, '\n\n\n\n'));
  assert.ok(nach.auswertung); assert.ok(!nach.sichtbar.includes('lern-auswertung'));
  const mitte = trenneAuswertung(`A\n${b}\nB`);
  assert.ok(mitte.auswertung); assert.match(mitte.sichtbar, /^A\s+B$/);
});

test('trenneAuswertung: früher zitierter Beispiel-Fence, echter Block zuletzt', () => {
  const r = trenneAuswertung('Формат:\n```lern-auswertung\n{beispiel}\n```\nДальше.\n' + BLOCK);
  assert.equal(r.auswertung.tagebuch, 'Git');
  assert.match(r.sichtbar, /\{beispiel\}/);
  assert.ok(!r.sichtbar.includes('"tagebuch"'));
});

test('starteLauf: JSON-Zeile über mehrere Chunks, Kyrillisch, result ohne Newline', async () => {
  const zeile = JSON.stringify({ type: 'result', is_error: false, result: 'Привет', session_id: 'S1' });
  const spawnFn = () => {
    const k = new EventEmitter();
    k.stdout = new EventEmitter(); k.stderr = new EventEmitter();
    k.kill = () => {};
    setImmediate(() => {
      k.stdout.emit('data', zeile.slice(0, 10)); k.stdout.emit('data', zeile.slice(10, 40)); k.stdout.emit('data', zeile.slice(40));
      k.emit('close', 0);
    });
    return k;
  };
  const r = await starteLauf({ text: 'x', spawnFn });
  assert.deepEqual(r, { text: 'Привет', sessionId: 'S1', fehler: null });
});

test('starteLauf: Deltas, dann Exit 1 → text leer; result ohne Text → fehler', async () => {
  const a = await starteLauf({ text: 'x', spawnFn: fake({ stdout: [delta('halb')], code: 1, stderr: 'boom' }) });
  assert.equal(a.text, ''); assert.match(a.fehler, /boom/);
  const b = await starteLauf({ text: 'x', spawnFn: fake({ stdout: [JSON.stringify({ type: 'result', is_error: false, result: '', session_id: 'S' })] }) });
  assert.equal(b.text, ''); assert.ok(b.fehler);
});

// Ein echter Kindprozess hält die Ereignisschleife offen, bis er beendet ist. Der Fake muss das auch tun:
// sonst hängt das Ergebnis nur noch am unref()-Timer für SIGKILL, die Schleife ist leer, und der
// Test-Runner von Node 22 bricht den Test ab ("cancelled 1" bei "fail 0", Exit-Code 1).
// Node 24 hält die Schleife selbst offen, dort fiel es nicht auf.
test('starteLauf: Timeout schickt SIGKILL nach SIGTERM', { timeout: 5000 }, async () => {
  const sig = [];
  const spawnFn = () => {
    const k = new EventEmitter();
    k.stdout = new EventEmitter(); k.stderr = new EventEmitter();
    const lebt = setTimeout(() => {}, 2000); // „Prozess läuft noch“ (begrenzt, damit ein Fehler nicht ewig hängt)
    k.kill = (s) => { sig.push(s); if (s === 'SIGKILL') setImmediate(() => { clearTimeout(lebt); k.emit('close', null); }); };
    return k;
  };
  const r = await starteLauf({ text: 'x', timeoutMs: 10, killNachMs: 10, spawnFn });
  assert.equal(r.fehler, 'timeout'); assert.deepEqual(sig, ['SIGTERM', 'SIGKILL']);
});

// Dasselbe ohne Fake: ein echter Prozess, der SIGTERM ignoriert. Beweist, dass der unref()-Timer im
// Betrieb feuert, weil der Kindprozess selbst die Ereignisschleife offen hält.
test('starteLauf: echter Prozess ignoriert SIGTERM und wird mit SIGKILL beendet', { timeout: 15000 }, async (t) => {
  const marke = join(mkdtempSync(join(tmpdir(), 'lern-')), 'bereit');
  const stur = "process.on('SIGTERM', () => {}); require('node:fs').writeFileSync(process.argv[1], ''); setInterval(() => {}, 1000);";
  const sig = []; let endSignal;
  const spawnFn = (bin, args, o) => {
    const k = spawn(process.execPath, ['-e', stur, marke], o);
    const kill = k.kill.bind(k);
    k.kill = (s) => { sig.push(s); return kill(s); };
    t.after(() => { kill('SIGKILL'); }); // auch bei einem Fehlschlag bleibt kein Prozess zurück
    k.on('exit', (code, signal) => { endSignal = signal; });
    // Erst weiter, wenn das Kind SIGTERM wirklich abfängt (sonst würde schon SIGTERM es beenden)
    const pause = new Int32Array(new SharedArrayBuffer(4));
    for (let i = 0; i < 1000 && !existsSync(marke); i++) Atomics.wait(pause, 0, 0, 10);
    assert.ok(existsSync(marke), 'Kindprozess wurde nicht bereit');
    return k;
  };
  const r = await starteLauf({ text: 'x', timeoutMs: 20, killNachMs: 20, spawnFn });
  assert.equal(r.fehler, 'timeout');
  assert.deepEqual(sig, ['SIGTERM', 'SIGKILL']);
  assert.equal(endSignal, 'SIGKILL');
});
