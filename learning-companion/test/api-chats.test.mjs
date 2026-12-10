import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { oeffneDb } from '../src/db.mjs';
import { ladeLernpfad, alleLektionen } from '../src/lernpfad.mjs';
import { starteServer } from '../src/server.mjs';
import { ladeConfig } from '../src/config.mjs';
import { parseTranskript } from '../src/sprache.mjs';

const lp = ladeLernpfad(new URL('../beispiel/lernpfad.example.json', import.meta.url).pathname);
const lek = alleLektionen(lp)[0];
const block = (o) => '```lern-auswertung\n' + JSON.stringify(o) + '\n```';

async function mitServer({ lauf, transkribiere, config: zus = {} } = {}, fn) {
  const daten = mkdtempSync(join(tmpdir(), 'lern-'));
  const config = { ...ladeConfig(), port: 0, erlaubterLogin: '', datenOrdner: daten, ...zus };
  const db = oeffneDb(':memory:');
  const aufrufe = [];
  const fake = lauf ?? (async (opts, delta) => { delta('При'); delta('вет'); return { text: 'Привет\n' + block({ kontrolle: null, tagebuch: 'x', luecken: [] }), sessionId: 's1', fehler: null }; });
  const s = await starteServer({ config, db, lp, lauf: async (o, d) => { aufrufe.push(o); return fake(o, d); }, transkribiere });
  const b = `http://127.0.0.1:${s.port}`;
  try { await fn(b, db, { daten, aufrufe, config }); } finally { await s.stop(); }
}
const post = (b, pfad, daten) => fetch(b + pfad, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(daten) });
const neuerChat = async (b, art = 'lektion') => (await (await post(b, '/api/chats', { art, lektionId: art === 'frei' ? undefined : lek.id })).json()).id;

function parseSse(text) {
  return text.split('\n\n').filter(Boolean).map((blk) => {
    const e = /^event: (.*)$/m.exec(blk)[1];
    return { e, d: JSON.parse(/^data: (.*)$/m.exec(blk)[1]) };
  });
}
async function sende(b, id, daten) {
  const r = await post(b, `/api/chats/${id}/nachricht`, daten);
  return { status: r.status, ereignisse: parseSse(await r.text()) };
}
const multipart = (name, inhalt, typ = 'application/octet-stream') => {
  const g = '----testgrenze';
  const kopf = Buffer.from(`--${g}\r\nContent-Disposition: form-data; name="datei"; filename="${name}"\r\nContent-Type: ${typ}\r\n\r\n`);
  const fuss = Buffer.from(`\r\n--${g}--\r\n`);
  return { body: Buffer.concat([kopf, inhalt, fuss]), headers: { 'content-type': `multipart/form-data; boundary=${g}` } };
};

test('Nachricht: SSE liefert Deltas und fertig, Antwort gespeichert, Lauf-Parameter', () => mitServer({}, async (b, db, k) => {
  const id = await neuerChat(b);
  const r = await sende(b, id, { text: 'Привет' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.ereignisse.map((x) => x.e), ['delta', 'delta', 'fertig']);
  assert.equal(r.ereignisse[2].d.text, 'Привет');
  assert.equal(r.ereignisse[2].d.xp, 0);
  const chat = await (await fetch(`${b}/api/chats/${id}`)).json();
  assert.deepEqual(chat.nachrichten.map((n) => n.rolle), ['user', 'assistant']);
  assert.equal(chat.nachrichten[1].text, 'Привет');
  const o = k.aufrufe[0];
  assert.equal(o.cwd, join(k.daten, 'arbeit', String(id)));
  assert.ok(existsSync(o.cwd));
  assert.equal(o.modell, 'sonnet');
  assert.equal(o.aufwand, 'medium');
  assert.match(o.text, new RegExp(lek.titel));
  // zweite Nachricht: Session wird fortgesetzt, kein Kontext mehr
  await sende(b, id, { text: 'Дальше', modell: 'opus', aufwand: 'high' });
  assert.equal(k.aufrufe[1].sessionId, 's1');
  assert.equal(k.aufrufe[1].modell, 'opus');
  assert.equal(k.aufrufe[1].aufwand, 'high');
  assert.equal(k.aufrufe[1].text, 'Дальше');
  assert.equal((await (await fetch(`${b}/api/chats/${id}`)).json()).modell, 'opus');
}));

test('Besprechung: +40 XP einmal pro Lektion, Lücke und Tagebuch gespeichert, Wiederholung +3 Tage', () => mitServer({
  lauf: async () => ({ text: 'Хорошо.\n' + block({ kontrolle: { gestellt: 2, richtig: 2 }, tagebuch: 'Разобрали git', luecken: ['rebase'] }), sessionId: 's', fehler: null }),
}, async (b, db) => {
  const id = await neuerChat(b);
  const r = await sende(b, id, { text: 'ответ' });
  const f = r.ereignisse.at(-1);
  assert.equal(f.e, 'fertig');
  assert.equal(f.d.xp, 40);
  assert.deepEqual(f.d.luecken, ['rebase']);
  assert.equal(f.d.text, 'Хорошо.');
  assert.equal(db.prepare("SELECT text FROM gedaechtnis WHERE art = 'luecke'").get().text, 'rebase');
  assert.equal(db.prepare("SELECT text FROM gedaechtnis WHERE art = 'tagebuch'").get().text, 'Разобрали git');
  const w = db.prepare('SELECT faellig_am FROM wiederholungen WHERE lektion_id = ?').all(lek.id);
  assert.equal(w.length, 1);
  assert.match(w[0].faellig_am, /^\d{4}-\d\d-\d\d$/);
  // zweite Besprechung derselben Lektion: kein weiteres XP, keine zweite offene Wiederholung
  const id2 = await neuerChat(b);
  const r2 = await sende(b, id2, { text: 'ещё раз' });
  assert.equal(r2.ereignisse.at(-1).d.xp, 0);
  assert.equal(db.prepare('SELECT SUM(punkte) AS s FROM xp').get().s, 40);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM wiederholungen').get().n, 1);
}));

test('XP: Werte werden begrenzt; freier Chat gibt kein XP', () => mitServer({
  lauf: async () => ({ text: 'a\n' + block({ kontrolle: { gestellt: 99, richtig: 500 }, tagebuch: '', luecken: [] }), sessionId: 's', fehler: null }),
}, async (b, db) => {
  const id = await neuerChat(b);
  assert.equal((await sende(b, id, { text: 'x' })).ereignisse.at(-1).d.xp, 40); // gestellt 5, richtig 5
  const frei = await neuerChat(b, 'frei');
  assert.equal((await sende(b, frei, { text: 'вопрос' })).ereignisse.at(-1).d.xp, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM xp WHERE art = 'besprechung'").get().n, 1);
  const c = await (await fetch(`${b}/api/chats/${frei}`)).json();
  assert.equal(c.titel, 'вопрос');
}));

test('Review 1: Lauf-Fehler -> event fehler, Nachricht bleibt, kein XP, keine Antwort', () => mitServer({
  lauf: async () => ({ text: '', sessionId: null, fehler: 'boom' }),
}, async (b, db) => {
  const id = await neuerChat(b);
  const r = await sende(b, id, { text: 'Мой ответ' });
  assert.deepEqual(r.ereignisse.map((x) => x.e), ['fehler']);
  assert.match(r.ereignisse[0].d.meldung, /Помощник сейчас недоступен/);
  const chat = await (await fetch(`${b}/api/chats/${id}`)).json();
  assert.deepEqual(chat.nachrichten.map((n) => [n.rolle, n.text]), [['user', 'Мой ответ']]);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM xp').get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM wiederholungen').get().n, 0);
}));

test('Chats: Liste gruppiert, Validierung', () => mitServer({}, async (b) => {
  await neuerChat(b, 'lektion'); await neuerChat(b, 'wiederholung'); await neuerChat(b, 'frei');
  const l = await (await fetch(b + '/api/chats')).json();
  assert.equal(l.lektion.length, 1);
  assert.equal(l.lektion[0].kapitelNr, 1);
  assert.equal(l.lektion[0].chats[0].titel, lek.titel);
  assert.equal(l.wiederholung.length, 1);
  assert.equal(l.frei.length, 1);
  assert.equal((await post(b, '/api/chats', { art: 'lektion', lektionId: 'nix' })).status, 404);
  assert.equal((await post(b, '/api/chats', { art: 'quatsch' })).status, 400);
  assert.equal((await fetch(b + '/api/chats/999')).status, 404);
  const id = await neuerChat(b);
  assert.equal((await post(b, `/api/chats/${id}/nachricht`, { text: '  ' })).status, 400);
}));

test('Review 2: Upload 21 MB -> 413, .exe -> 415, PNG -> 200 (Datei im Arbeitsordner)', () => mitServer({}, async (b, db, k) => {
  const id = await neuerChat(b);
  const hin = (m) => fetch(`${b}/api/dateien?chatId=${id}`, { method: 'POST', ...m });
  assert.equal((await hin(multipart('gross.png', Buffer.alloc(21 * 1024 * 1024, 1), 'image/png'))).status, 413);
  assert.equal((await hin(multipart('virus.exe', Buffer.from('MZ'), 'application/octet-stream'))).status, 415);
  const r = await hin(multipart('bild.png', Buffer.from([137, 80, 78, 71, 1, 2, 3]), 'image/png'));
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.name, 'bild.png');
  const z = db.prepare('SELECT * FROM materialien WHERE id = ?').get(j.id);
  assert.ok(z.datei.startsWith(join(k.daten, 'arbeit', String(id))));
  assert.ok(existsSync(z.datei));
  assert.equal(z.lektion_id, lek.id);
  // Material wird beim Senden an den Assistenten übergeben
  await sende(b, id, { text: 'смотри', materialIds: [j.id] });
  assert.match(k.aufrufe[0].text, /bild\.png/);
  assert.equal((await fetch(`${b}/api/dateien?chatId=999`, { method: 'POST', ...multipart('a.png', Buffer.from('x')) })).status, 404);
}));

test('Review 3: Sprache leer -> 400, Fehler -> 502, Erfolg -> Text', async () => {
  const aufnahme = (n) => ({ method: 'POST', headers: { 'content-type': 'audio/webm;codecs=opus' }, body: Buffer.alloc(n, 7) });
  await mitServer({ transkribiere: async () => 'x' }, async (b) => {
    const r = await fetch(b + '/api/sprache', aufnahme(0));
    assert.equal(r.status, 400);
    assert.equal((await r.json()).fehler, 'Запись пустая');
    assert.equal((await fetch(b + '/api/sprache', aufnahme(100))).status, 400);
    assert.equal((await fetch(b + '/api/sprache', { method: 'POST', headers: { 'content-type': 'audio/wav' }, body: Buffer.alloc(2000) })).status, 415);
  });
  await mitServer({ transkribiere: async () => { throw new Error('whisper kaputt'); } }, async (b, db, k) => {
    const r = await fetch(b + '/api/sprache', aufnahme(5000));
    assert.equal(r.status, 502);
    assert.equal((await r.json()).fehler, 'Не удалось распознать запись');
  });
  let gesehen;
  await mitServer({ transkribiere: async (datei) => { gesehen = datei; return ' привет мир '; } }, async (b, db, k) => {
    const r = await fetch(b + '/api/sprache', aufnahme(5000));
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { text: 'привет мир' });
    assert.ok(gesehen.startsWith(k.daten));
    assert.ok(!existsSync(gesehen), 'temporäre Aufnahme gelöscht');
  });
});

test('parseTranskript: erste Zeile Sprache, Rest Text', () => {
  assert.equal(parseTranskript('ru\nпривет\nмир\n'), 'привет\nмир');
  assert.equal(parseTranskript('ru\n'), '');
});

test('Kontext: Materialien, Gedächtnis, Obsidian-Treffer nach Dateiname (max 5, nur Namen)', async () => {
  const vault = mkdtempSync(join(tmpdir(), 'vault-'));
  mkdirSync(join(vault, 'sub'));
  for (const n of ['Урок Git 1.md', 'sub/GIT branching.md', 'andere.md', 'git2.txt', `${lek.titel.split(/\W+/).find((w) => w.length >= 4) ?? 'zzzz'} Notiz.md`]) writeFileSync(join(vault, n), 'geheim');
  for (let i = 0; i < 8; i++) writeFileSync(join(vault, `git-${i}.md`), 'x');
  await mitServer({ config: { vaultLesen: vault } }, async (b, db) => {
    db.prepare('INSERT INTO gedaechtnis (lektion_id, art, text, zeit) VALUES (?, ?, ?, ?)').run(lek.id, 'luecke', 'rebase', 'z');
    const k = await (await fetch(`${b}/api/kontext/${lek.id}`)).json();
    assert.equal(k.gedaechtnis[0].text, 'rebase');
    assert.ok(k.obsidian.length >= 1 && k.obsidian.length <= 5);
    assert.ok(k.obsidian.every((n) => !n.includes('/') && !n.endsWith('.md')));
    assert.ok(!k.obsidian.includes('andere'));
    assert.equal(JSON.stringify(k).includes('geheim'), false);
    assert.equal((await fetch(b + '/api/kontext/nix')).status, 404);
  });
});

test('Statische Seite und Vendor-Fallback', () => mitServer({}, async (b) => {
  assert.equal((await fetch(b + '/helfer.html')).status, 200);
  assert.equal((await fetch(b + '/js/helfer.mjs')).status, 200);
  const v = await fetch(b + '/vendor/mermaid/mermaid.min.js');
  assert.ok([200, 404].includes(v.status));
}));

test('Lesezugriff: pfadgebundene Allow-Regeln, Deny für Daten/Config, kein nacktes Read; Prompt ohne absolute Upload-Pfade', () => mitServer({ config: { vaultLesen: '/v/notizen' } }, async (b, db, k) => {
  const { claudeArgumente } = await import('../src/assistent/lauf.mjs');
  const id = await neuerChat(b);
  const up = await (await fetch(`${b}/api/dateien?chatId=${id}`, { method: 'POST', ...multipart('a.png', Buffer.from('x'), 'image/png') })).json();
  await sende(b, id, { text: 'hi', materialIds: [up.id] });
  const o = k.aufrufe[0];
  const args = claudeArgumente(o);
  const erlaubt = args[args.indexOf('--allowedTools') + 1].split(',');
  const verboten = args[args.indexOf('--disallowedTools') + 1].split(',');
  const chatOrdner = join(k.daten, 'arbeit', String(id));
  assert.ok(!erlaubt.includes('Read') && !erlaubt.includes('Grep') && !erlaubt.includes('Glob'));
  for (const w of ['Read', 'Grep', 'Glob']) {
    assert.ok(erlaubt.includes(`${w}(/${chatOrdner}/**)`), w);
    assert.ok(erlaubt.includes(`${w}(//v/notizen/**)`), w);
    assert.ok(!verboten.includes(`${w}(/${k.daten}/*)`), 'kein Muster über ganz daten/');
    for (const n of ['lern.db*', 'lernpfad.json', 'tmp/**', 'sandbox/**']) assert.ok(verboten.includes(`${w}(/${k.daten}/${n})`), `${w} ${n}`);
    assert.ok(verboten.some((r) => r.startsWith(`${w}(//`) && r.endsWith('/config/**)')), w);
  }
  // kein Deny-Muster darf etwas im eigenen Chat-Ordner treffen (gitignore-artig: `*` trifft auch Unterordner, `**` alles darunter)
  const trifft = (muster, pfad) => {
    const re = new RegExp(`^${muster.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\u0000/g, '.*')}(/.*)?$`);
    return re.test(pfad);
  };
  const datei = `/${chatOrdner}/${up.name ?? 'a.png'}`;
  for (const r of verboten.filter((x) => /^(Read|Grep|Glob)\(/.test(x))) {
    const muster = r.slice(r.indexOf('(') + 1, -1).replace(/^\//, '');
    assert.ok(!trifft(muster, datei.replace(/^\//, '')), `Deny ${r} trifft Upload ${datei}`);
  }
  assert.ok(trifft(`/${k.daten}/lern.db*`, `/${k.daten}/lern.db-wal`), 'Matcher selbst funktioniert');
  assert.ok(verboten.includes('Bash'));
  assert.ok(!o.text.includes(k.daten), 'keine absoluten Pfade im Prompt');
  assert.match(o.text, /a\.png/);
}));

test('Zweite Nachricht im selben Chat während Lauf -> 409', async () => {
  let frei; const warte = new Promise((ok) => { frei = ok; });
  await mitServer({ lauf: async () => { await warte; return { text: 'ok', sessionId: 's', fehler: null }; } }, async (b) => {
    const id = await neuerChat(b);
    const erste = post(b, `/api/chats/${id}/nachricht`, { text: 'eins' });
    await new Promise((r) => setTimeout(r, 100));
    assert.equal((await post(b, `/api/chats/${id}/nachricht`, { text: 'zwei' })).status, 409);
    frei();
    assert.equal((await erste).status, 200);
  });
});

test('Upload: Traversal-Name bleibt im Chat-Ordner; fremde materialIds werden ignoriert', () => mitServer({}, async (b, db, k) => {
  const a = await neuerChat(b), c = await neuerChat(b);
  const r = await (await fetch(`${b}/api/dateien?chatId=${a}`, { method: 'POST', ...multipart('../../x\u0007.png', Buffer.from('x'), 'image/png') })).json();
  const z = db.prepare('SELECT * FROM materialien WHERE id = ?').get(r.id);
  assert.ok(z.datei.startsWith(join(k.daten, 'arbeit', String(a)) + '/'));
  assert.equal(r.name, 'x.png');
  await sende(b, c, { text: 'hi', materialIds: [r.id] });
  assert.ok(!k.aufrufe[0].text.includes('x.png'));
}));

test('Fremde Webseite / falscher Content-Type / kein Objekt', () => mitServer({}, async (b) => {
  const fremd = await fetch(b + '/api/chats', { method: 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-site': 'cross-site' }, body: JSON.stringify({ art: 'frei' }) });
  assert.equal(fremd.status, 403);
  const gleich = await fetch(b + '/api/chats', { method: 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }, body: JSON.stringify({ art: 'frei' }) });
  assert.equal(gleich.status, 200);
  assert.equal((await fetch(b + '/api/chats', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{"art":"frei"}' })).status, 415);
  assert.equal((await fetch(b + '/api/chats', { method: 'POST', headers: { 'content-type': 'application/json' }, body: 'null' })).status, 400);
  const id = await neuerChat(b);
  assert.equal((await fetch(`${b}/api/chats/${id}/nachricht`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: 'null' })).status, 400);
}));

test('Besprechung: zählt das beste Ergebnis, einmal pro Lektion (max. 40 gesamt)', async () => {
  const ergebnisse = [{ gestellt: 1, richtig: 0 }, { gestellt: 2, richtig: 2 }, { gestellt: 2, richtig: 1 }];
  let n = 0;
  await mitServer({ lauf: async () => ({ text: 'a\n' + block({ kontrolle: ergebnisse[n++], tagebuch: '', luecken: [] }), sessionId: 's', fehler: null }) }, async (b, db) => {
    const id = await neuerChat(b);
    const xp = [];
    for (let i = 0; i < 3; i++) xp.push((await sende(b, id, { text: `x${i}` })).ereignisse.at(-1).d.xp);
    assert.deepEqual(xp, [20, 20, 0]); // 20 (schwach), +20 auf 40 (voll), kein Abzug / keine Doppelung
    assert.equal(db.prepare("SELECT SUM(punkte) AS s FROM xp WHERE art = 'besprechung'").get().s, 40);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM xp WHERE art = 'besprechung'").get().n, 1);
  });
});

// ---------- Löschen / Rücknahme ----------
const del = (b, pfad) => fetch(b + pfad, { method: 'DELETE' });

test('DELETE Chat: löscht Chat, Nachrichten, Materialien, Ordner; Gedächtnis und XP bleiben', () => mitServer({
  lauf: async () => ({ text: 'Ок\n' + block({ kontrolle: { gestellt: 2, richtig: 2 }, tagebuch: 'merk', luecken: ['l1'] }), sessionId: 's1', fehler: null }),
}, async (b, db, k) => {
  const id = await neuerChat(b);
  await sende(b, id, { text: 'Привет' });
  const m = multipart('a.txt', Buffer.from('hallo'), 'text/plain');
  await fetch(`${b}/api/dateien?chatId=${id}`, { method: 'POST', ...m });
  const ordner = join(k.daten, 'arbeit', String(id));
  assert.ok(existsSync(ordner));
  const xpVorher = db.prepare('SELECT SUM(punkte) AS s FROM xp').get().s;
  const r = await del(b, `/api/chats/${id}`);
  assert.equal(r.status, 200);
  assert.equal(existsSync(ordner), false);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM chats').get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM nachrichten').get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM materialien').get().n, 0);
  assert.ok(db.prepare('SELECT COUNT(*) AS n FROM gedaechtnis').get().n > 0);
  assert.equal(db.prepare('SELECT SUM(punkte) AS s FROM xp').get().s, xpVorher);
  assert.equal((await del(b, `/api/chats/${id}`)).status, 404);
  assert.equal((await fetch(`${b}/api/chats/${id}`)).status, 404);
}));

test('DELETE Chat: laufender Lauf -> 409; Fremd-Origin -> 403; Nicht-Ziffern -> 404', () => {
  let frei;
  const wartet = new Promise((ok) => { frei = ok; });
  return mitServer({ lauf: async () => { await wartet; return { text: 'x', sessionId: 's', fehler: null }; } }, async (b) => {
    const id = await neuerChat(b);
    const p = sende(b, id, { text: 'hi' });
    await new Promise((ok) => setTimeout(ok, 100));
    assert.equal((await del(b, `/api/chats/${id}`)).status, 409);
    frei();
    await p;
    assert.equal((await fetch(`${b}/api/chats/${id}`, { method: 'DELETE', headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
    assert.equal((await del(b, '/api/chats/abc')).status, 404);
    assert.equal((await del(b, '/api/chats/..%2f..')).status, 404);
    assert.equal((await del(b, `/api/chats/${id}`)).status, 200);
  });
});

test('DELETE Lektion erledigt: nimmt nur Lektions-XP zurück, idempotent, 404 bei unbekannt', () => mitServer({}, async (b, db) => {
  await fetch(`${b}/api/lektion/${lek.id}/erledigt`, { method: 'POST' });
  db.prepare("INSERT INTO xp (zeit, art, punkte, bezug) VALUES (?, 'besprechung', 30, ?)").run(new Date().toISOString(), lek.id);
  db.prepare('INSERT INTO konspekte (kapitel_id, datei, zeit) VALUES (?, ?, ?)').run('kx', 'k.md', 'z');
  assert.equal((await del(b, `/api/lektion/${lek.id}/erledigt`)).status, 200);
  assert.equal(db.prepare('SELECT erledigt_am FROM lektion_status WHERE lektion_id = ?').get(lek.id).erledigt_am, null);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM xp WHERE art = 'lektion'").get().n, 0);
  assert.equal(db.prepare("SELECT SUM(punkte) AS s FROM xp WHERE art = 'besprechung'").get().s, 30);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM konspekte').get().n, 1);
  assert.equal((await del(b, `/api/lektion/${lek.id}/erledigt`)).status, 200);
  assert.equal((await del(b, '/api/lektion/gibtsnicht/erledigt')).status, 404);
  // erneut erledigen gibt wieder genau 20 XP
  await fetch(`${b}/api/lektion/${lek.id}/erledigt`, { method: 'POST' });
  assert.equal(db.prepare("SELECT SUM(punkte) AS s FROM xp WHERE art = 'lektion'").get().s, 20);
}));
