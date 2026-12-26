import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import http from 'node:http';
import { oeffneDb } from '../src/db.mjs';
import { starteServer } from '../src/server.mjs';
import { ladeConfig } from '../src/config.mjs';
import { ladeKatalog, parseCheckAusgabe, pruefeAufgabeJson } from '../src/sandbox/katalog.mjs';
import { baueRunArgs, baueTerminalArgs, baueSkriptArgs, parseErstelltAm, erzeugeDocker, LEBENSDAUER_MS } from '../src/sandbox/docker.mjs';
import { parseAufgabe, parsePruefung, saubereAusgabe, aufgabenPrompt } from '../src/sandbox/assistent.mjs';
import { pruefeUpgrade, ladeTerminalModule } from '../src/sandbox/terminal.mjs';

const katalog = ladeKatalog();

// ---------- Katalog ----------
test('Katalog: 6 Aufgaben, je setup.sh/check.sh, Skills git und linux', () => {
  assert.deepEqual(katalog.map((k) => k.id).sort(), ['git-branch-basis', 'git-merge-konflikt', 'git-rebase-einfach', 'linux-dateien', 'linux-pipes', 'linux-rechte']);
  assert.equal(katalog.filter((k) => k.skill === 'git').length, 3);
  assert.equal(katalog.filter((k) => k.skill === 'linux').length, 3);
  for (const k of katalog) {
    assert.ok(k.setup.startsWith('#!/bin/bash') && k.check.startsWith('#!/bin/bash'), k.id);
    assert.ok(k.punkte.length >= 3 && /[А-Яа-я]/.test(k.titel + k.beschreibung + k.hinweis), k.id);
  }
});

test('Katalog: ungültige aufgabe.json wird abgelehnt, kaputter Ordner übersprungen', () => {
  assert.throws(() => pruefeAufgabeJson({ id: 'x', skill: 'git', titel: 't', beschreibung: 'b', punkte: [], hinweis: 'h' }, 'x'));
  assert.throws(() => pruefeAufgabeJson({ id: 'y', skill: 'git', titel: 't', beschreibung: 'b', punkte: ['a'], hinweis: 'h' }, 'x'));
  const d = mkdtempSync(join(tmpdir(), 'kat-'));
  mkdirSync(join(d, 'kaputt'));
  writeFileSync(join(d, 'kaputt', 'aufgabe.json'), '{');
  const fehler = [];
  assert.deepEqual(ladeKatalog(d, (e) => fehler.push(e.message)), []);
  assert.equal(fehler.length, 1);
});

test('check-Ausgabe: OK/FAIL-Zeilen, Rest ignoriert', () => {
  const r = parseCheckAusgabe('Hinweis\nOK ветка слита\nFAIL нет маркеров\r\nOKAY x\nOK  обе цены \n');
  assert.deepEqual(r.punkte, [{ text: 'ветка слита', ok: true }, { text: 'нет маркеров', ok: false }, { text: 'обе цены', ok: true }]);
  assert.equal(r.ok, false);
  assert.equal(parseCheckAusgabe('OK a\nOK b').ok, true);
  assert.equal(parseCheckAusgabe('').ok, false);
  assert.equal(parseCheckAusgabe('Fehler: nichts\n').ok, false);
});

// ---------- Skripte wirklich ausführen (ohne Container, im Temp-HOME) ----------
const LOESUNGEN = {
  'git-merge-konflikt': 'cd shop && git merge feature/preise >/dev/null 2>&1; printf "# shop\\nPreis Basic: 9 EUR\\nPreis Pro: 19 EUR\\n" > README.md && git add README.md && git commit -q -m Merge',
  'git-branch-basis': 'cd blog && git switch -q -c feature/kontakt && echo Kontakte > kontakt.md && git add kontakt.md && git commit -q -m Kontakt && git switch -q main',
  'git-rebase-einfach': 'cd notes && git switch -q feature/footer && git rebase main >/dev/null 2>&1',
  'linux-dateien': 'cd arbeit && mkdir archiv && mv *.log archiv/ && cp notes.md archiv/notes-backup.md && rm c.txt',
  'linux-rechte': 'cd skripte && chmod u+x deploy.sh && chmod 600 geheim.txt && chmod a+r oeffentlich.txt',
  'linux-pipes': "grep ' 404$' daten/zugriffe.log | wc -l > ergebnis.txt; cut -d' ' -f1 daten/zugriffe.log | sort | uniq -c | sort -rn | head -1 | awk '{print $2}' > top-ip.txt; grep ' 404$' daten/zugriffe.log | cut -d' ' -f3 | sort -u > fehler-pfade.txt",
};
function bash(home, skript, extra = {}) {
  return spawnSync('bash', ['-c', skript], { env: { PATH: process.env.PATH, HOME: home, LANG: 'C.UTF-8', ...extra }, encoding: 'utf8', cwd: home });
}
for (const k of katalog) {
  test(`Skripte lokal: ${k.id} ungelöst = FAIL, mit Lösung = alles OK`, () => {
    const home = mkdtempSync(join(tmpdir(), 'sb-'));
    for (const s of [k.setup, k.check]) assert.equal(spawnSync('bash', ['-n'], { input: s }).status, 0);
    const s = bash(home, k.setup);
    assert.equal(s.status, 0, s.stderr);
    // Startwert wie der Server: nach dem Setup per Befehl lesen und als LERN_START an die Prüfung geben
    const env = k.startwert ? { LERN_START: bash(home, k.startwert).stdout.trim() } : {};
    const vorher = parseCheckAusgabe(bash(home, k.check, env).stdout);
    assert.equal(vorher.punkte.length, k.punkte.length);
    assert.equal(vorher.ok, false);
    assert.ok(vorher.punkte.some((p) => !p.ok), 'ungelöst braucht mindestens eine FAIL-Zeile');
    assert.deepEqual(vorher.punkte.map((p) => p.text), k.punkte); // Prüftexte = Checkliste der Seite
    const l = bash(home, LOESUNGEN[k.id]);
    assert.equal(l.status, 0, l.stderr);
    const nachher = parseCheckAusgabe(bash(home, k.check, env).stdout);
    assert.deepEqual(nachher.punkte.map((p) => p.ok), k.punkte.map(() => true), JSON.stringify(nachher.punkte));
    assert.equal(nachher.ok, true);
    // Setup ist wiederholbar (Zurücksetzen)
    assert.equal(bash(home, k.setup).status, 0);
    assert.equal(parseCheckAusgabe(bash(home, k.check, env).stdout).ok, false);
  });
}

test('linux-pipes: genau die Befehle aus der Подсказка bestehen die Prüfung (Zähler vor der IP)', () => {
  const k = katalog.find((x) => x.id === 'linux-pipes');
  const home = mkdtempSync(join(tmpdir(), 'sb-'));
  bash(home, k.setup);
  bash(home, "grep ' 404$' daten/zugriffe.log | wc -l > ergebnis.txt; cut -d' ' -f1 daten/zugriffe.log | sort | uniq -c | sort -rn | head -1 > top-ip.txt; grep ' 404$' daten/zugriffe.log | cut -d' ' -f3 | sort -u > fehler-pfade.txt");
  assert.match(readFileSync(join(home, 'top-ip.txt'), 'utf8'), /^\s*6 10\.0\.0\.5/);
  assert.equal(parseCheckAusgabe(bash(home, k.check).stdout).ok, true);
});

test('git-branch-basis: ohne/mit falschem LERN_START gilt main nicht als unverändert', () => {
  const k = katalog.find((x) => x.id === 'git-branch-basis');
  const home = mkdtempSync(join(tmpdir(), 'sb-'));
  bash(home, k.setup);
  bash(home, LOESUNGEN[k.id]);
  assert.equal(parseCheckAusgabe(bash(home, k.check).stdout).ok, false);
  assert.equal(parseCheckAusgabe(bash(home, k.check, { LERN_START: 'abc' }).stdout).ok, false);
});

test('git-merge-konflikt: halber Merge (Marker entfernt, nicht committet) zählt nicht als gelöst', () => {
  const k = katalog.find((x) => x.id === 'git-merge-konflikt');
  const home = mkdtempSync(join(tmpdir(), 'sb-'));
  bash(home, k.setup);
  bash(home, 'cd shop && git merge feature/preise >/dev/null 2>&1; printf "Preis Basic: 9\\nPreis Pro: 19\\n" > README.md');
  assert.equal(parseCheckAusgabe(bash(home, k.check).stdout).ok, false);
});

// ---------- Docker-Argumente ----------
test('docker run: Flags exakt', () => {
  assert.deepEqual(baueRunArgs({ name: 'lern-abc', image: 'img:1' }), [
    'run', '-d', '--name', 'lern-abc', '--label', 'lern-assistent=1',
    '--network', 'none', '--memory', '256m', '--memory-swap', '256m', '--cpus', '0.5', '--pids-limit', '128', '--read-only', '--init',
    '--tmpfs', '/home/lernen:rw,exec,nosuid,uid=1000,gid=1000,mode=755,size=64m', '--tmpfs', '/tmp:rw,nosuid,size=16m',
    '--security-opt', 'no-new-privileges', '--cap-drop', 'ALL', '--user', 'lernen', '--workdir', '/home/lernen', '--hostname', 'sandbox',
    'img:1', 'sleep', 'infinity']);
});

test('docker run: Fallback-Stufen behalten die Härtung, lassen nur Limits weg', () => {
  const s1 = baueRunArgs({ name: 'n', image: 'i', stufe: 1 });
  for (const f of ['--memory', '--memory-swap', '--cpus', '--init']) assert.ok(!s1.includes(f), f);
  for (const f of ['--pids-limit', '--read-only', '--cap-drop', '--security-opt', '--tmpfs']) assert.ok(s1.includes(f), f);
  assert.equal(s1[s1.indexOf('--network') + 1], 'none');
  assert.equal(s1[s1.indexOf('--user') + 1], 'lernen');
  const s2 = baueRunArgs({ name: 'n', image: 'i', stufe: 2 });
  assert.ok(!s2.includes('--pids-limit') && s2.includes('--network') && s2.includes('--read-only'));
});

test('Docker-Verwaltung: docker run scheitert an --cpus -> neuer Versuch ohne Limits, Härtung bleibt', async () => {
  const f = fakeRun({
    run: (a) => (a.includes('--cpus') ? { code: 125, stdout: '', stderr: 'docker: Error response from daemon: NanoCPUs can not be set, as your kernel does not support CPU cfs period/quota' } : { code: 0, stdout: 'abc', stderr: '' }),
  });
  const d = erzeugeDocker({}, { run: f.run });
  const { containerId } = await d.starte(null, 1);
  const runs = f.aufrufe.filter((a) => a.args[0] === 'run');
  assert.equal(runs.length, 2);
  assert.ok(runs[0].args.includes('--cpus') && !runs[1].args.includes('--cpus'));
  for (const f2 of ['--read-only', '--cap-drop', '--security-opt']) assert.ok(runs[1].args.includes(f2), f2);
  assert.equal(runs[1].args[runs[1].args.indexOf('--network') + 1], 'none');
  assert.ok(f.aufrufe.some((a) => a.args[0] === 'rm' && a.args.includes(containerId))); // Rest des ersten Versuchs entfernt
  assert.equal(d.istAktiv(containerId), true);
});

test('Docker-Verwaltung: anderer Fehler (z. B. Image fehlt) -> kein Fallback', async () => {
  const f = fakeRun({ run: () => ({ code: 125, stdout: '', stderr: 'Unable to find image' }) });
  const d = erzeugeDocker({}, { run: f.run });
  await assert.rejects(() => d.starte(null, 1), /Container-Start/);
  assert.equal(f.aufrufe.filter((a) => a.args[0] === 'run').length, 1);
});

test('docker exec: Skript als Argument, Terminal mit/ohne pty', () => {
  assert.deepEqual(baueSkriptArgs('c1', 'echo hi'), ['exec', '-e', 'HOME=/home/lernen', '-w', '/home/lernen', 'c1', 'bash', '-c', 'echo hi']);
  assert.deepEqual(baueTerminalArgs('c1', { pty: true }).slice(0, 2), ['exec', '-it']);
  assert.deepEqual(baueTerminalArgs('c1', { pty: true }).slice(-2), ['bash', '-l']);
  const o = baueTerminalArgs('c1', { pty: false });
  assert.equal(o[1], '-i');
  assert.deepEqual(o.slice(-5), ['script', '-q', '-c', 'bash -l', '/dev/null']);
});

test('parseErstelltAm', () => {
  assert.equal(parseErstelltAm('2026-12-10 10:00:00 +0100 CET'), Date.parse('2026-12-10T09:00:00Z'));
  assert.equal(parseErstelltAm('müll'), null);
});

// ---------- Docker-Verwaltung mit Fake-run ----------
function fakeRun(antworten = {}) {
  const aufrufe = [];
  const run = async (bin, args, opt) => {
    aufrufe.push({ bin, args, opt });
    return (antworten[args[0]] ?? (() => ({ code: 0, stdout: '', stderr: '' })))(args);
  };
  return { run, aufrufe };
}

test('Docker-Verwaltung: starten, Setup, prüfen, zurücksetzen, stoppen', async () => {
  const f = fakeRun({ exec: (a) => ({ code: 0, stdout: a.at(-1).includes('check') ? 'OK a\nFAIL b\n' : '', stderr: '' }) });
  const d = erzeugeDocker({ dockerBin: 'podman', sandboxImage: 'x:1' }, { run: f.run });
  const k = { setup: 'echo setup', check: 'echo check', punkte: ['a', 'b'] };
  const { containerId } = await d.starte(k, 7);
  assert.match(containerId, /^lern-[0-9a-f]{12}$/);
  assert.equal(f.aufrufe[0].bin, 'podman');
  assert.equal(f.aufrufe[0].args.at(-3), 'x:1');
  assert.deepEqual(f.aufrufe[1].args.slice(-3), ['bash', '-c', 'echo setup']);
  assert.equal(d.containerFuer(7), containerId);
  assert.equal(d.istAktiv(containerId), true);
  assert.deepEqual(await d.pruefe(containerId, k), { ok: false, punkte: [{ text: 'a', ok: true }, { text: 'b', ok: false }] });
  const neu = await d.setzeZurueck(containerId, k);
  assert.notEqual(neu.containerId, containerId);
  assert.equal(d.istAktiv(containerId), false);
  assert.ok(f.aufrufe.some((a) => a.args[0] === 'rm' && a.args.includes(containerId)));
  assert.equal(d.containerFuer(7), neu.containerId);
  await d.stoppeAlle();
  assert.equal(d.istAktiv(neu.containerId), false);
});

test('Docker-Verwaltung: Setup schlägt fehl -> Container wird entfernt, Fehler', async () => {
  const f = fakeRun({ exec: () => ({ code: 1, stdout: '', stderr: 'kaputt' }) });
  const d = erzeugeDocker({}, { run: f.run });
  await assert.rejects(() => d.starte({ setup: 'x' }, 1), /Setup/);
  assert.ok(f.aufrufe.some((a) => a.args[0] === 'rm'));
  assert.equal(d.containerFuer(1), null);
});

test('Docker-Verwaltung: Auto-Stopp nach Lebensdauer, Verlauf auf 8 KB begrenzt', async () => {
  assert.equal(LEBENSDAUER_MS, 60 * 60 * 1000);
  const f = fakeRun();
  const d = erzeugeDocker({}, { run: f.run, lebensdauerMs: 20 });
  const { containerId } = await d.starte(null, 1);
  d.haengeVerlaufAn(containerId, 'a'.repeat(9000));
  d.haengeVerlaufAn(containerId, 'ENDE');
  assert.equal(d.verlauf(containerId).length, 8192);
  assert.ok(d.verlauf(containerId).endsWith('ENDE'));
  await new Promise((ok) => setTimeout(ok, 80));
  assert.equal(d.istAktiv(containerId), false);
  assert.ok(f.aufrufe.some((a) => a.args[0] === 'rm' && a.args.includes(containerId)));
});

test('Docker-Verwaltung: Sweep entfernt verwaiste Container sofort, verwaltete erst nach 60 min', async () => {
  const jetzt = Date.parse('2026-12-10T12:00:00Z');
  let eigen = '';
  const f = fakeRun({
    info: () => ({ code: 0, stdout: '27', stderr: '' }),
    ps: () => ({ code: 0, stderr: '', stdout: `lern-verwaist\t2026-12-10 11:59:00 +0000 UTC\n${eigen}\t2026-12-10 11:30:00 +0000 UTC\n` }),
  });
  const d = erzeugeDocker({}, { run: f.run, jetzt: () => jetzt });
  ({ containerId: eigen } = await d.starte(null, 1));
  assert.equal(await d.aufraeumen(), 1); // eigener (30 min alt) bleibt, verwaister (1 min alt) geht
  assert.ok(f.aufrufe.some((a) => a.args[0] === 'ps' && a.args.includes('label=lern-assistent=1')));
  assert.deepEqual(f.aufrufe.filter((a) => a.args[0] === 'rm').map((a) => a.args[2]), ['lern-verwaist']);
  assert.equal(d.istAktiv(eigen), true);
  const g = fakeRun({ info: () => ({ code: 1, stdout: '', stderr: 'nein' }) });
  const d3 = erzeugeDocker({}, { run: g.run });
  assert.equal(await d3.verfuegbar(), false);
  assert.equal(await d3.aufraeumen(), 0);
});

test('Docker-Verwaltung: verwaltete Container älter als 60 min werden im Sweep entfernt', async () => {
  let t = Date.parse('2026-12-10T12:00:00Z');
  let eigen = '';
  const f = fakeRun({
    info: () => ({ code: 0, stdout: '27', stderr: '' }),
    ps: () => ({ code: 0, stderr: '', stdout: `${eigen}\t2026-12-10 12:00:00 +0000 UTC\n` }),
  });
  const d = erzeugeDocker({}, { run: f.run, jetzt: () => t });
  ({ containerId: eigen } = await d.starte(null, 1));
  assert.equal(await d.aufraeumen(), 0);
  t += 61 * 60 * 1000;
  assert.equal(await d.aufraeumen(), 1);
  assert.equal(d.istAktiv(eigen), false);
});

test('Docker-Verwaltung: docker run mit Fehler/Zeitlimit hinterlässt keinen Container; fehlgeschlagenes rm wird beim Sweep wiederholt', async () => {
  let rmFehler = true;
  const f = fakeRun({
    run: () => ({ code: -1, stdout: '', stderr: 'Zeitlimit' }),
    rm: () => (rmFehler ? { code: 1, stdout: '', stderr: 'busy' } : { code: 0, stdout: '', stderr: '' }),
    info: () => ({ code: 0, stdout: '27', stderr: '' }),
    ps: () => ({ code: 0, stdout: '', stderr: '' }),
  });
  const d = erzeugeDocker({}, { run: f.run });
  await assert.rejects(() => d.starte(null, 1), /Container-Start/);
  const name = f.aufrufe.find((a) => a.args[0] === 'rm').args[2];
  assert.equal(d.istAktiv(name), false);
  rmFehler = false;
  await d.aufraeumen();
  assert.equal(f.aufrufe.filter((a) => a.args[0] === 'rm' && a.args[2] === name).length, 2); // zweiter Versuch
});

test('Docker-Verwaltung: Prüfung verlangt Exit 0 und volle Punktzahl, sonst alles FAIL mit Hinweis; LERN_START wird gesetzt', async () => {
  let ausgabe = { code: 0, stdout: 'OK a\nOK b\n', stderr: '' };
  const f = fakeRun({ exec: (a) => (a.at(-1) === 'echo check' ? ausgabe : { code: 0, stdout: 'abc123\n', stderr: '' }) });
  const d = erzeugeDocker({}, { run: f.run });
  const k = { setup: 'echo setup', check: 'echo check', startwert: 'echo start', punkte: ['a', 'b'] };
  const { containerId } = await d.starte(k, 1);
  assert.equal((await d.pruefe(containerId, k)).ok, true);
  const exec = f.aufrufe.filter((a) => a.args[0] === 'exec').at(-1).args;
  assert.ok(exec.join(' ').includes('-e LERN_START=abc123'));
  for (const schlecht of [{ code: 0, stdout: 'OK a\n', stderr: '' }, { code: -1, stdout: 'OK a\nOK b\n', stderr: 'Zeitlimit' }, { code: 1, stdout: 'OK a\nOK b\n', stderr: '' }]) {
    ausgabe = schlecht;
    const r = await d.pruefe(containerId, k);
    assert.equal(r.ok, false);
    assert.deepEqual(r.punkte, [{ text: 'a', ok: false }, { text: 'b', ok: false }]);
    assert.match(r.notiz, /Не удалось/);
  }
});

// ---------- Assistent-JSON ----------
const aufgabeJson = (o = {}) => JSON.stringify({ titel: 'Diagramm', beschreibung: 'Zeichne', punkte: ['a', 'b'], hinweis: 'h', mermaid: true, startText: 'flowchart LR', ...o });

test('parseAufgabe: streng', () => {
  assert.deepEqual(parseAufgabe(aufgabeJson()), { titel: 'Diagramm', beschreibung: 'Zeichne', punkte: ['a', 'b'], hinweis: 'h', mermaid: true, startText: 'flowchart LR' });
  assert.equal(parseAufgabe('```json\n' + aufgabeJson() + '\n```').mermaid, true);
  assert.equal(parseAufgabe(aufgabeJson({ mermaid: false })).startText, '');
  assert.equal(parseAufgabe(aufgabeJson({ mermaid: undefined })).mermaid, false);
  for (const schlecht of [
    'Вот задание: ' + aufgabeJson(), '[]', 'kein json', aufgabeJson({ titel: '' }), aufgabeJson({ punkte: [] }), aufgabeJson({ punkte: ['a', 5] }),
    aufgabeJson({ punkte: Array(7).fill('x') }), aufgabeJson({ mermaid: 'ja' }), aufgabeJson({ hinweis: undefined }), aufgabeJson({ beschreibung: 'x'.repeat(2000) }),
  ]) assert.equal(parseAufgabe(schlecht), null, schlecht.slice(0, 60));
});

test('parsePruefung: ok nur wenn alle Punkte ok', () => {
  assert.deepEqual(parsePruefung('{"punkte":[{"text":"a","ok":true},{"text":"b","ok":true}],"ok":true}'), { ok: true, punkte: [{ text: 'a', ok: true }, { text: 'b', ok: true }] });
  assert.equal(parsePruefung('{"punkte":[{"text":"a","ok":true},{"text":"b","ok":false}],"ok":true}').ok, false);
  assert.equal(parsePruefung('{"punkte":[{"text":"a","ok":true}],"ok":false}').ok, false);
  assert.equal(parsePruefung('{"punkte":[{"text":"a"}]}'), null);
  assert.equal(parsePruefung('{"punkte":[]}'), null);
  assert.equal(parsePruefung('nein'), null);
});

test('saubereAusgabe: ANSI und Steuerzeichen raus; Prompt nennt Lektion', () => {
  assert.equal(saubereAusgabe('\x1b[32mgrün\x1b[0m\r\nok\x07'), 'grün\nok');
  assert.match(aufgabenPrompt({ titel: 'Python Basics', skill: 'python' }), /Python Basics/);
});

// ---------- Upgrade-Prüfung ----------
test('Upgrade: Login, Host, Origin, Pfad, Container, fehlendes ws', () => {
  const sandbox = { istAktiv: (id) => id === 'lern-0123456789ab' };
  const basis = { config: { erlaubterLogin: '' }, port: 8740, sandbox, terminalModul: { ws: {} } };
  const req = (o = {}) => ({ method: 'GET', url: '/ws/terminal/lern-0123456789ab', headers: { host: '127.0.0.1:8740', origin: 'http://127.0.0.1:8740' }, ...o });
  assert.deepEqual(pruefeUpgrade(req(), basis), { ok: true, containerId: 'lern-0123456789ab' });
  assert.equal(pruefeUpgrade(req({ headers: { host: 'evil.example:8740' } }), basis).status, 403);
  assert.equal(pruefeUpgrade(req({ headers: { host: '127.0.0.1:8740', origin: 'http://evil.example' } }), basis).status, 403);
  assert.equal(pruefeUpgrade(req({ url: '/ws/terminal/lern-ffffffffffff' }), basis).status, 404);
  assert.equal(pruefeUpgrade(req({ url: '/ws/terminal/../etc' }), basis).status, 404);
  assert.equal(pruefeUpgrade(req(), { ...basis, terminalModul: { ws: null } }).status, 503);
  const tail = { ...basis, config: { erlaubterLogin: 'user@example' } };
  assert.equal(pruefeUpgrade(req({ headers: { host: 'x', origin: 'http://x' } }), tail).status, 403);
  assert.equal(pruefeUpgrade(req({ headers: { host: 'x', origin: 'http://x', 'tailscale-user-login': 'user@example' } }), tail).ok, true);
});

test('ladeTerminalModule: fehlende Pakete -> null, kein Absturz', async () => {
  assert.deepEqual(await ladeTerminalModule(async () => { throw new Error('nicht da'); }), { ws: null, pty: null });
});

test('ladeTerminalModule: findet ws/node-pty am Namespace oder am Default', async () => {
  class WSS {}
  const spawn = () => {};
  // ws-Form: WebSocketServer am Namespace, Default ohne (so verhält sich das echte ws)
  const a = await ladeTerminalModule(async (n) => (n === 'ws' ? { WebSocketServer: WSS, default: class WS {} } : { default: { spawn } }));
  assert.equal(a.ws.WebSocketServer, WSS);
  assert.equal(a.pty.spawn, spawn);
  // Gegenform: alles nur am Default
  const b = await ladeTerminalModule(async (n) => (n === 'ws' ? { default: { WebSocketServer: WSS } } : { spawn }));
  assert.equal(b.ws.WebSocketServer, WSS);
  assert.equal(b.pty.spawn, spawn);
  // Modul ohne die Eigenschaft -> null
  assert.deepEqual(await ladeTerminalModule(async () => ({ default: class X {} })), { ws: null, pty: null });
});

// ---------- API ----------
const lp = { titel: 't', kapitel: [{ id: 'k1', titel: 'K', lektionen: [
  { id: 'l-git', titel: 'Git', skill: 'git', kapitel: 'k1', links: [] },
  { id: 'l-py', titel: 'Python', skill: 'python', kapitel: 'k1', links: [] },
] }] };
const post = (b, pfad, daten = {}) => fetch(b + pfad, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(daten) });

// Fake spiegelt die echte Reihenfolge: Eintrag VOR dem Start, bereit erst danach. containerFuer liefert
// absichtlich auch noch startende IDs (schlimmster Fall), damit der Lock der API getestet wird.
function fakeSandbox({ docker = true, pruefErgebnis = { ok: true, punkte: [{ text: 'a', ok: true }] } } = {}) {
  const s = { docker, gestartet: [], zurueck: [], aktiv: new Map(), n: 0, verlaufText: '', bin: 'docker', pruefErgebnis, verzoegerung: 0, startFehler: null };
  s.verfuegbar = async () => s.docker;
  s.starte = async (k, aufgabeId) => {
    const id = `lern-${String(++s.n).padStart(12, '0')}`;
    s.gestartet.push({ k, aufgabeId });
    s.aktiv.set(aufgabeId, id);
    if (s.verzoegerung) await new Promise((ok) => setTimeout(ok, s.verzoegerung));
    if (s.startFehler) { s.aktiv.delete(aufgabeId); throw new Error(s.startFehler); }
    return { containerId: id };
  };
  s.containerFuer = (aid) => s.aktiv.get(aid) ?? null;
  s.pruefe = async () => s.pruefErgebnis;
  s.setzeZurueck = async (alt, k) => { s.zurueck.push(alt); const aid = [...s.aktiv].find(([, v]) => v === alt)[0]; return s.starte(k, aid); };
  s.verlauf = () => s.verlaufText;
  s.istAktiv = (id) => [...s.aktiv.values()].includes(id);
  s.haengeVerlaufAn = () => {};
  s.stoppeAlle = async () => {};
  return s;
}

async function mitServer({ sandbox = fakeSandbox(), lauf, terminalModul = { ws: null, pty: null } } = {}, fn) {
  const daten = mkdtempSync(join(tmpdir(), 'lern-'));
  const config = { ...ladeConfig(), port: 0, erlaubterLogin: '', datenOrdner: daten };
  const db = oeffneDb(':memory:');
  const aufrufe = [];
  const s = await starteServer({ config, db, lp, lauf: async (o, d) => { aufrufe.push(o); return lauf(o, d); }, sandbox, katalog, terminalModul });
  const b = `http://127.0.0.1:${s.port}`;
  try { await fn(b, db, { sandbox, aufrufe, port: s.port }); } finally { await s.stop(); }
}
const xp = (db) => ({ ...db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(punkte),0) AS s FROM xp WHERE art = 'sandbox'").get() });
const zeilen = (db) => db.prepare('SELECT COUNT(*) AS n FROM sandbox_aufgaben').get().n;

test('API Status: docker/terminal', async () => {
  await mitServer({ sandbox: fakeSandbox({ docker: false }) }, async (b) => {
    assert.deepEqual(await (await fetch(b + '/api/sandbox/status')).json(), { docker: false, terminal: false });
  });
  await mitServer({ terminalModul: { ws: { WebSocketServer: class { constructor() { this.clients = new Set(); } } }, pty: null } }, async (b) => {
    assert.deepEqual(await (await fetch(b + '/api/sandbox/status')).json(), { docker: true, terminal: true });
  });
});

test('API: Katalog-Aufgabe (git) -> Container, Prüfung gelöst +50 XP nur einmal', async () => {
  await mitServer({ lauf: async () => { throw new Error('kein Lauf erwartet'); } }, async (b, db, k) => {
    const r = await (await post(b, '/api/sandbox/aufgabe', { lektionId: 'l-git' })).json();
    assert.equal(r.aufgabe.quelle, 'katalog');
    assert.equal(r.aufgabe.skill, 'git');
    assert.equal(r.aufgabe.xp, 50);
    assert.match(r.containerId, /^lern-/);
    assert.equal('check' in r.aufgabe || 'setup' in r.aufgabe, false);
    const p = await (await post(b, `/api/sandbox/${r.aufgabe.id}/pruefen`)).json();
    assert.equal(p.ok, true);
    assert.equal(p.xp, 50);
    assert.equal((await (await post(b, `/api/sandbox/${r.aufgabe.id}/pruefen`)).json()).xp, 0);
    assert.deepEqual(xp(db), { n: 1, s: 50 });
    assert.equal(db.prepare("SELECT bezug FROM xp WHERE art = 'sandbox'").get().bezug, String(r.aufgabe.id));
    const r2 = await (await post(b, '/api/sandbox/aufgabe', { lektionId: 'l-git' })).json();
    assert.notEqual(r2.aufgabe.id, r.aufgabe.id); // gelöst -> nächste Katalog-Aufgabe
    assert.equal(k.sandbox.gestartet.length, 2);
  });
});

test('API: nicht bestanden -> keine XP; zurücksetzen startet neuen Container', async () => {
  const sb = fakeSandbox({ pruefErgebnis: { ok: false, punkte: [{ text: 'a', ok: false }] } });
  await mitServer({ sandbox: sb }, async (b, db) => {
    const r = await (await post(b, '/api/sandbox/aufgabe', { lektionId: 'l-git' })).json();
    assert.equal((await (await post(b, `/api/sandbox/${r.aufgabe.id}/pruefen`)).json()).ok, false);
    assert.deepEqual(xp(db), { n: 0, s: 0 });
    const z = await (await post(b, `/api/sandbox/${r.aufgabe.id}/zuruecksetzen`)).json();
    assert.notEqual(z.containerId, r.containerId);
    assert.deepEqual(sb.zurueck, [r.containerId]);
  });
});

test('API: ohne Docker 503 für Katalog-Aufgabe, kein DB-Eintrag, kein Lauf', async () => {
  await mitServer({ sandbox: fakeSandbox({ docker: false }), lauf: async () => { throw new Error('kein Lauf'); } }, async (b, db) => {
    const r = await post(b, '/api/sandbox/aufgabe', { lektionId: 'l-git' });
    assert.equal(r.status, 503);
    assert.equal((await r.json()).fehler, 'Песочница пока не установлена');
    assert.equal(zeilen(db), 0);
    assert.equal((await post(b, '/api/sandbox/aufgabe', { lektionId: 'gibts-nicht' })).status, 404);
  });
});

test('API: Mermaid-Aufgabe vom Assistenten geht ohne Docker; Prüfung +50 XP einmal; Lauf ohne Werkzeuge', async () => {
  let n = 0;
  const lauf = async () => (++n === 1
    ? { text: aufgabeJson(), sessionId: null, fehler: null }
    : { text: JSON.stringify({ punkte: [{ text: 'a', ok: true }, { text: 'b', ok: true }], ok: true }), sessionId: null, fehler: null });
  await mitServer({ sandbox: fakeSandbox({ docker: false }), lauf }, async (b, db, k) => {
    const r = await (await post(b, '/api/sandbox/aufgabe', { lektionId: 'l-py' })).json();
    assert.equal(r.aufgabe.quelle, 'assistent');
    assert.equal(r.aufgabe.mermaid, true);
    assert.equal(r.aufgabe.startText, 'flowchart LR');
    assert.equal(r.containerId, null);
    const o = k.aufrufe[0];
    assert.deepEqual(o.verboten, ['Read', 'Grep', 'Glob']);
    assert.equal(o.erlaubt, undefined);
    assert.match(o.text, /Python/);
    assert.equal((await post(b, `/api/sandbox/${r.aufgabe.id}/pruefen`, {})).status, 400); // Text fehlt
    const p = await (await post(b, `/api/sandbox/${r.aufgabe.id}/pruefen`, { mermaid: 'flowchart LR\nA-->B' })).json();
    assert.equal(p.ok, true);
    assert.equal(p.xp, 50);
    assert.match(k.aufrufe[1].text, /A-->B/);
    assert.equal((await (await post(b, `/api/sandbox/${r.aufgabe.id}/pruefen`, { mermaid: 'flowchart LR\nA-->B' })).json()).xp, 0);
    assert.deepEqual(xp(db), { n: 1, s: 50 });
    assert.equal((await post(b, `/api/sandbox/${r.aufgabe.id}/zuruecksetzen`)).status, 400);
  });
});

test('API: ungültige Assistenten-Antwort -> 502; Lauf-Fehler -> 502; Terminal-Aufgabe ohne Docker -> 503 ohne Eintrag', async () => {
  for (const lauf of [
    async () => ({ text: 'Вот задание без JSON', sessionId: null, fehler: null }),
    async () => ({ text: '', sessionId: null, fehler: 'timeout' }),
  ]) {
    await mitServer({ lauf }, async (b, db) => {
      const r = await post(b, '/api/sandbox/aufgabe', { lektionId: 'l-py' });
      assert.equal(r.status, 502);
      assert.match((await r.json()).fehler, /Помощник/);
      assert.equal(zeilen(db), 0);
    });
  }
  await mitServer({ sandbox: fakeSandbox({ docker: false }), lauf: async () => ({ text: aufgabeJson({ mermaid: false }), sessionId: null, fehler: null }) }, async (b, db) => {
    assert.equal((await post(b, '/api/sandbox/aufgabe', { lektionId: 'l-py' })).status, 503);
    assert.equal(zeilen(db), 0);
  });
});

test('API: Terminal-Aufgabe vom Assistenten prüft mit Terminal-Verlauf', async () => {
  const sb = fakeSandbox();
  sb.verlaufText = '\x1b[32mlernen@sandbox\x1b[0m$ echo hi\nhi\n';
  let n = 0;
  const lauf = async () => (++n === 1
    ? { text: aufgabeJson({ mermaid: false }), sessionId: null, fehler: null }
    : { text: JSON.stringify({ punkte: [{ text: 'a', ok: true }], ok: true }), sessionId: null, fehler: null });
  await mitServer({ sandbox: sb, lauf }, async (b, db, k) => {
    const r = await (await post(b, '/api/sandbox/aufgabe', { lektionId: 'l-py' })).json();
    assert.match(r.containerId, /^lern-/);
    assert.equal(sb.gestartet[0].k, null); // kein vom Assistenten geschriebenes Skript
    assert.equal((await (await post(b, `/api/sandbox/${r.aufgabe.id}/pruefen`)).json()).ok, true);
    assert.match(k.aufrufe[1].text, /lernen@sandbox\$ echo hi/);
    assert.doesNotMatch(k.aufrufe[1].text, /\x1b/);
  });
});

test('API: Katalog erschöpft -> Assistent erzeugt Aufgabe; ungelöste wird weiterverwendet, neu:true erzeugt neue', async () => {
  let n = 0;
  const lauf = async () => { n++; return { text: aufgabeJson(), sessionId: null, fehler: null }; };
  await mitServer({ lauf }, async (b, db) => {
    for (const k of katalog.filter((x) => x.skill === 'git')) {
      db.prepare("INSERT INTO sandbox_aufgaben (quelle, lektion_id, titel, daten_json, geloest_am) VALUES ('katalog', 'l-git', ?, ?, '2026-12-01T00:00:00Z')").run(k.titel, JSON.stringify({ katalogId: k.id }));
    }
    const r = await (await post(b, '/api/sandbox/aufgabe', { lektionId: 'l-git' })).json();
    assert.equal(r.aufgabe.quelle, 'assistent');
    assert.equal((await (await post(b, '/api/sandbox/aufgabe', { lektionId: 'l-git' })).json()).aufgabe.id, r.aufgabe.id);
    assert.equal(n, 1);
    assert.notEqual((await (await post(b, '/api/sandbox/aufgabe', { lektionId: 'l-git', neu: true })).json()).aufgabe.id, r.aufgabe.id);
    assert.equal(n, 2);
  });
});

test('Upgrade ohne ws: 503; falscher Origin: 403', async () => {
  await mitServer({}, async (b) => {
    const anfrage = (headers) => new Promise((ok, fehler) => {
      const req = http.request(`${b}/ws/terminal/lern-0123456789ab`, { headers: { connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==', ...headers } });
      req.on('response', (res) => { res.resume(); ok(res.statusCode); });
      req.on('upgrade', () => ok(101));
      req.on('error', fehler);
      req.end();
    });
    assert.equal(await anfrage({}), 503);
    assert.equal(await anfrage({ origin: 'http://evil.example' }), 403);
  });
});

// ---------- Integration (nur mit echtem Docker bzw. ws) ----------
const dockerDa = spawnSync('docker', ['info'], { stdio: 'ignore' }).status === 0
  && spawnSync('docker', ['image', 'inspect', 'lern-assistent-sandbox:1'], { stdio: 'ignore' }).status === 0;
const skipDocker = dockerDa ? false : 'Docker oder Image lern-assistent-sandbox:1 nicht vorhanden';

test('Integration: git-merge-konflikt ungelöst ok:false, mit Lösung ok:true; Container ohne Netz, read-only', { skip: skipDocker }, async () => {
  const d = erzeugeDocker({});
  const k = katalog.find((x) => x.id === 'git-merge-konflikt');
  const { containerId } = await d.starte(k, 1);
  try {
    assert.equal((await d.pruefe(containerId, k)).ok, false);
    const loesung = spawnSync('docker', ['exec', containerId, 'bash', '-c', LOESUNGEN['git-merge-konflikt']], { encoding: 'utf8' });
    assert.equal(loesung.status, 0, loesung.stderr);
    assert.equal((await d.pruefe(containerId, k)).ok, true);
    assert.notEqual(spawnSync('docker', ['exec', containerId, 'bash', '-c', 'exec 3<>/dev/tcp/1.1.1.1/53'], { encoding: 'utf8' }).status, 0);
    assert.notEqual(spawnSync('docker', ['exec', containerId, 'bash', '-c', 'touch /usr/x'], { encoding: 'utf8' }).status, 0);
    const neu = await d.setzeZurueck(containerId, k);
    assert.equal((await d.pruefe(neu.containerId, k)).ok, false);
  } finally { await d.stoppeAlle(); }
});

const wsModul = await ladeTerminalModule();
test('Integration: Terminal per WebSocket', { skip: skipDocker || (wsModul.ws ? false : 'Paket ws fehlt') }, async () => {
  const d = erzeugeDocker({});
  const daten = mkdtempSync(join(tmpdir(), 'lern-'));
  const config = { ...ladeConfig(), port: 0, erlaubterLogin: '', datenOrdner: daten };
  const s = await starteServer({ config, db: oeffneDb(':memory:'), lp, lauf: async () => ({}), sandbox: d, katalog, terminalModul: wsModul });
  const { containerId } = await d.starte(null, 1);
  try {
    const ausgabe = await new Promise((ok, fehler) => {
      const ws = new wsModul.ws.WebSocket(`ws://127.0.0.1:${s.port}/ws/terminal/${containerId}`, { headers: { origin: `http://127.0.0.1:${s.port}` } });
      let text = '';
      ws.on('open', () => ws.send(Buffer.from('echo hallo-$((1+2))\n'), { binary: true }));
      ws.on('message', (m) => { text += m.toString(); if (text.includes('hallo-3')) { ws.close(); ok(text); } });
      ws.on('error', fehler);
      setTimeout(() => fehler(new Error('Zeitlimit')), 15000);
    });
    assert.match(ausgabe, /hallo-3/);
    assert.match(d.verlauf(containerId), /hallo-3/);
  } finally { await s.stop(); }
});

test('API: XP für Assistenten-Aufgaben höchstens einmal je Lektion', async () => {
  const lauf = async (o) => (/Ты проверяешь/.test(o.text)
    ? { text: JSON.stringify({ punkte: [{ text: 'a', ok: true }], ok: true }), sessionId: null, fehler: null }
    : { text: aufgabeJson(), sessionId: null, fehler: null });
  await mitServer({ sandbox: fakeSandbox({ docker: false }), lauf }, async (b, db) => {
    const a1 = (await (await post(b, '/api/sandbox/aufgabe', { lektionId: 'l-py' })).json()).aufgabe;
    assert.equal((await (await post(b, `/api/sandbox/${a1.id}/pruefen`, { mermaid: 'x' })).json()).xp, 50);
    const a2 = (await (await post(b, '/api/sandbox/aufgabe', { lektionId: 'l-py' })).json()).aufgabe;
    assert.notEqual(a2.id, a1.id);
    const p2 = await (await post(b, `/api/sandbox/${a2.id}/pruefen`, { mermaid: 'x' })).json();
    assert.equal(p2.ok, true);
    assert.equal(p2.xp, 0);
    assert.equal(db.prepare('SELECT geloest_am FROM sandbox_aufgaben WHERE id = ?').get(a2.id).geloest_am !== null, true);
    assert.deepEqual(xp(db), { n: 1, s: 50 });
  });
});

test('API: gleichzeitige Aufrufe für dieselbe Katalog-Aufgabe starten nur einen Container', async () => {
  const sb = fakeSandbox();
  sb.verzoegerung = 50;
  await mitServer({ sandbox: sb }, async (b) => {
    const [r1, r2] = await Promise.all([post(b, '/api/sandbox/aufgabe', { lektionId: 'l-git' }), post(b, '/api/sandbox/aufgabe', { lektionId: 'l-git' })]);
    const [a, c] = [await r1.json(), await r2.json()];
    assert.equal(a.containerId, c.containerId);
    assert.equal(sb.gestartet.length, 1);
  });
});

test('API: Weiterverwendung einer Assistenten-Aufgabe, Container-Start scheitert -> 503 (kein 500)', async () => {
  const sb = fakeSandbox();
  let n = 0;
  const lauf = async () => { n++; return { text: aufgabeJson({ mermaid: false }), sessionId: null, fehler: null }; };
  await mitServer({ sandbox: sb, lauf }, async (b) => {
    assert.equal((await post(b, '/api/sandbox/aufgabe', { lektionId: 'l-py' })).status, 200);
    sb.aktiv.clear(); // Container verschwunden
    sb.starte = async () => { throw new Error('kaputt'); };
    const r = await post(b, '/api/sandbox/aufgabe', { lektionId: 'l-py' });
    assert.equal(r.status, 503);
    assert.equal(n, 1);
  });
});

test('API: gleichzeitiger Start schlägt fehl -> beide 503, keine nutzbare ID', async () => {
  const sb = fakeSandbox();
  sb.verzoegerung = 30;
  sb.startFehler = 'kaputt';
  await mitServer({ sandbox: sb }, async (b) => {
    const rs = await Promise.all([post(b, '/api/sandbox/aufgabe', { lektionId: 'l-git' }), post(b, '/api/sandbox/aufgabe', { lektionId: 'l-git' })]);
    assert.deepEqual(rs.map((r) => r.status), [503, 503]);
    assert.equal(sb.gestartet.length, 1);
    assert.equal(sb.aktiv.size, 0);
  });
});

test('Docker-Verwaltung: Container ist erst nach Start+Setup bereit (containerFuer, istAktiv, pruefe); Fehlstart hinterlässt keine ID', async () => {
  let freigeben;
  const tor = new Promise((ok) => { freigeben = ok; });
  let setupFehler = false;
  const f = fakeRun({});
  const run = async (bin, args, o) => {
    if (args[0] === 'exec' && args.at(-1) === 'echo setup') { await tor; if (setupFehler) return { code: 1, stdout: '', stderr: 'x' }; }
    return f.run(bin, args, o);
  };
  const d = erzeugeDocker({}, { run });
  const k = { setup: 'echo setup', check: 'echo check', punkte: ['a'] };
  const start = d.starte(k, 5);
  await new Promise((ok) => setTimeout(ok, 20));
  const id = f.aufrufe.find((a) => a.args[0] === 'run').args[3];
  assert.equal(d.containerFuer(5), null);
  assert.equal(d.istAktiv(id), false);
  await assert.rejects(() => d.pruefe(id, k), /nicht aktiv/);
  freigeben();
  assert.equal((await start).containerId, id);
  assert.equal(d.containerFuer(5), id);
  assert.equal(d.istAktiv(id), true);
  // Fehlstart
  setupFehler = true;
  await assert.rejects(() => d.starte(k, 6), /Setup/);
  assert.equal(d.containerFuer(6), null);
});
