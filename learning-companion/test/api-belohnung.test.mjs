import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { oeffneDb } from '../src/db.mjs';
import { ladeLernpfad, alleLektionen } from '../src/lernpfad.mjs';
import { starteServer } from '../src/server.mjs';
import { ladeConfig } from '../src/config.mjs';
import { systemPrompt, kontextPrompt } from '../src/assistent/prompt.mjs';

const lp = ladeLernpfad(new URL('../beispiel/lernpfad.example.json', import.meta.url).pathname);
const lek = alleLektionen(lp)[0];
const block = (o) => '```lern-auswertung\n' + JSON.stringify(o) + '\n```';

async function mitServer({ lauf, config: zus = {}, transkribiere } = {}, fn) {
  const daten = mkdtempSync(join(tmpdir(), 'lern-'));
  const config = { ...ladeConfig(), port: 0, erlaubterLogin: '', datenOrdner: daten, startDatum: '2026-12-01', zielDatum: '2027-02-28', ...zus };
  const db = oeffneDb(':memory:');
  const fake = lauf ?? (async () => ({ text: 'ok\n' + block({ kontrolle: null, tagebuch: 'x', luecken: [] }), sessionId: 's', fehler: null }));
  const s = await starteServer({ config, db, lp, lauf: fake, transkribiere });
  try { await fn(`http://127.0.0.1:${s.port}`, db, s) } finally { await s.stop(); }
}
const sendeJson = (b, methode, pfad, daten) => fetch(b + pfad, { method: methode, headers: { 'content-type': 'application/json' }, body: JSON.stringify(daten ?? {}) });
const xpSumme = (db) => db.prepare('SELECT COALESCE(SUM(punkte),0) AS s FROM xp').get().s;

async function wiederholungChat(b, db, kontrolle) {
  db.prepare('INSERT INTO wiederholungen (lektion_id, faellig_am) VALUES (?, ?)').run(lek.id, '2020-01-01');
  const r = await sendeJson(b, 'POST', `/api/wiederholung/${lek.id}`);
  assert.equal(r.status, 200);
  const chat = await r.json();
  assert.equal(chat.art, 'wiederholung');
  return chat;
}
const wiederholungsLauf = (kontrolle) => async () => ({ text: 'Итог\n' + block({ kontrolle, tagebuch: 'w', luecken: [] }), sessionId: 's', fehler: null });

test('Wiederholung 2/3 richtig: +30 XP einmal, erledigt', () => mitServer({ lauf: wiederholungsLauf({ gestellt: 3, richtig: 2 }) }, async (b, db) => {
  const chat = await wiederholungChat(b, db);
  const r = await sendeJson(b, 'POST', `/api/chats/${chat.id}/nachricht`, { text: 'ответы' });
  assert.match(await r.text(), /event: fertig/);
  assert.equal(xpSumme(db), 30);
  const w = db.prepare('SELECT * FROM wiederholungen').get();
  assert.ok(w.erledigt_am);
  assert.equal(db.prepare("SELECT bezug FROM xp WHERE art = 'wiederholung'").get().bezug, String(w.id));
  // zweite Auswertung im selben Chat: kein weiteres XP
  await (await sendeJson(b, 'POST', `/api/chats/${chat.id}/nachricht`, { text: 'ещё' })).text();
  assert.equal(xpSumme(db), 30);
  assert.deepEqual((await (await fetch(b + '/api/status')).json()).wiederholungFaellig, []);
}));

test('Wiederholung 1/3 richtig: kein XP, bleibt fällig', () => mitServer({ lauf: wiederholungsLauf({ gestellt: 3, richtig: 1 }) }, async (b, db) => {
  const chat = await wiederholungChat(b, db);
  await (await sendeJson(b, 'POST', `/api/chats/${chat.id}/nachricht`, { text: 'ответы' })).text();
  assert.equal(xpSumme(db), 0);
  assert.equal(db.prepare('SELECT erledigt_am FROM wiederholungen').get().erledigt_am, null);
  assert.equal((await (await fetch(b + '/api/status')).json()).wiederholungFaellig.length, 1);
}));

test('Wiederholung: unbekannte Lektion 404, Prompt ohne Zwei-Sätze-Einstieg', () => mitServer({}, async (b) => {
  assert.equal((await sendeJson(b, 'POST', '/api/wiederholung/gibt-es-nicht')).status, 404);
  const k = kontextPrompt({ art: 'wiederholung', lektion: lek });
  assert.match(k, /повторени/i);
  assert.doesNotMatch(k, /в двух предложениях/);
  assert.match(k, /3/);
  assert.match(systemPrompt(), /повторени/i);
}));

test('status: konstanten', () => mitServer({}, async (b) => {
  const s = await (await fetch(b + '/api/status')).json();
  assert.deepEqual(s.konstanten, { xpWiederholung: 30, fragenWiederholung: 3 });
}));

test('Boss zweimal: 150 XP einmal; Trophäen-Liste', () => mitServer({}, async (b, db) => {
  const k = lp.kapitel[0];
  const r1 = await sendeJson(b, 'POST', `/api/kapitel/${k.id}/boss`, { githubUrl: 'https://github.com/x/y' });
  assert.equal(r1.status, 200);
  const r2 = await sendeJson(b, 'POST', `/api/kapitel/${k.id}/boss`, {});
  assert.equal(r2.status, 200);
  assert.equal(xpSumme(db), 150);
  const t = await (await fetch(b + '/api/trophaeen')).json();
  assert.equal(t.length, lp.kapitel.length);
  assert.equal(t[0].kapitelId, k.id);
  assert.equal(t[0].boss, k.boss.titel);
  assert.ok(t[0].erledigtAm);
  assert.equal(t[0].githubUrl, 'https://github.com/x/y', 'zweiter Aufruf ohne Link überschreibt nicht');
  assert.equal(t[1].erledigtAm, null);
  assert.equal((await sendeJson(b, 'POST', '/api/kapitel/gibts-nicht/boss')).status, 404);
}));

test('Boss: ungültige GitHub-URL -> 400, nichts gespeichert', () => mitServer({}, async (b, db) => {
  const k = lp.kapitel[0];
  for (const u of ['http://github.com/x/y', 'https://evil.com/x', 'https://github.com.evil.com/x', 'javascript:alert(1)', 'https://user@github.com/x', 5]) {
    assert.equal((await sendeJson(b, 'POST', `/api/kapitel/${k.id}/boss`, { githubUrl: u })).status, 400, String(u));
  }
  assert.equal(xpSumme(db), 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM trophaeen').get().n, 0);
}));

test('Geschenk speichern und überspringen', () => mitServer({}, async (b, db) => {
  const k = lp.kapitel[0];
  let s = await (await fetch(b + '/api/status')).json();
  assert.equal(s.kapitel[0].geschenkGefragt, false);
  assert.equal((await sendeJson(b, 'PUT', `/api/kapitel/${k.id}/geschenk`, { text: '  Кофе  ' })).status, 200);
  s = await (await fetch(b + '/api/status')).json();
  assert.equal(s.kapitel[0].geschenk, 'Кофе');
  assert.equal(s.kapitel[0].geschenkGefragt, true);
  const k2 = lp.kapitel[1];
  assert.equal((await sendeJson(b, 'PUT', `/api/kapitel/${k2.id}/geschenk`, { text: '' })).status, 200);
  s = await (await fetch(b + '/api/status')).json();
  assert.equal(s.kapitel[1].geschenk, null);
  assert.equal(s.kapitel[1].geschenkGefragt, true);
  assert.equal((await sendeJson(b, 'PUT', '/api/kapitel/nix/geschenk', { text: 'a' })).status, 404);
  assert.equal((await sendeJson(b, 'PUT', `/api/kapitel/${k.id}/geschenk`, { text: 5 })).status, 400);
}));

test('Fix a: vorhandene Zeile mit erledigt_am NULL wird erledigt, XP einmal', () => mitServer({}, async (b, db) => {
  db.prepare('INSERT INTO lektion_status (lektion_id, erledigt_am) VALUES (?, NULL)').run(lek.id);
  for (let i = 0; i < 2; i++) assert.equal((await fetch(`${b}/api/lektion/${lek.id}/erledigt`, { method: 'POST' })).status, 200);
  assert.ok(db.prepare('SELECT erledigt_am FROM lektion_status WHERE lektion_id = ?').get(lek.id).erledigt_am);
  assert.equal(xpSumme(db), 20);
}));

test('Fix b: Host-Prüfung bei lokalem Betrieb', async () => {
  const anfrage = (port, host) => new Promise((ok, err) => {
    http.get({ host: '127.0.0.1', port, path: '/api/status', headers: { host } }, (res) => { res.resume(); res.on('end', () => ok(res.statusCode)); }).on('error', err);
  });
  await mitServer({}, async (b, db, s) => {
    assert.equal(await anfrage(s.port, `127.0.0.1:${s.port}`), 200);
    assert.equal(await anfrage(s.port, `localhost:${s.port}`), 200);
    assert.equal(await anfrage(s.port, `evil.example:${s.port}`), 403);
    assert.equal(await anfrage(s.port, 'evil.example'), 403);
  });
  // hinter tailscale serve: Host egal, Login zählt
  await mitServer({ config: { erlaubterLogin: 'a@b.c' } }, async (b, db, s) => {
    const r = await new Promise((ok, err) => http.get({ host: '127.0.0.1', port: s.port, path: '/api/status', headers: { host: 'mein.tailnet.ts.net', 'tailscale-user-login': 'a@b.c' } }, (res) => { res.resume(); res.on('end', () => ok(res.statusCode)); }).on('error', err));
    assert.equal(r, 200);
  });
});

test('Fix c: aktuell und stand sind gruppe-aware', () => mitServer({}, async (b, db) => {
  const mk = (id) => fetch(`${b}/api/lektion/${id}/erledigt`, { method: 'POST' });
  for (const id of ['k1-shell-1', 'k1-netz-1', 'k2-python-2']) await mk(id); // Gruppe über das zweite Mitglied erledigt
  const s = await (await fetch(b + '/api/status')).json();
  assert.equal(s.aktuell.lektionId, 'k2-python-3', 'anderes Gruppenmitglied wird übersprungen');
  const py = s.skills.find((x) => x.id === 'python');
  assert.equal(py.stand, 0.5, 'Gruppe zählt einmal');
}));

test('Fix f: /api/sprache akzeptiert audio/mp4', () => mitServer({ transkribiere: async () => 'привет' }, async (b) => {
  const r = await fetch(b + '/api/sprache', { method: 'POST', headers: { 'content-type': 'audio/mp4' }, body: Buffer.alloc(5000, 1) });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { text: 'привет' });
}));

test('Review 1: keine Wiederholungs-XP vor Fälligkeit', () => mitServer({ lauf: wiederholungsLauf({ gestellt: 3, richtig: 3 }) }, async (b, db) => {
  const morgen = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
  db.prepare('INSERT INTO wiederholungen (lektion_id, faellig_am) VALUES (?, ?)').run(lek.id, morgen);
  const chat = await (await sendeJson(b, 'POST', `/api/wiederholung/${lek.id}`)).json();
  await (await sendeJson(b, 'POST', `/api/chats/${chat.id}/nachricht`, { text: 'a' })).text();
  assert.equal(xpSumme(db), 0);
  assert.equal(db.prepare('SELECT erledigt_am FROM wiederholungen').get().erledigt_am, null);
}));

test('Review 1: Farming-Schleife bringt je fälliger Zeile nur einmal XP', async () => {
  let kontrolle = null;
  await mitServer({ lauf: async () => ({ text: 'x\n' + block({ kontrolle, tagebuch: '', luecken: [] }), sessionId: 's', fehler: null }) }, async (b, db) => {
    const lchat = await (await sendeJson(b, 'POST', '/api/chats', { art: 'lektion', lektionId: lek.id })).json();
    await (await sendeJson(b, 'POST', `/api/chats/${lchat.id}/nachricht`, { text: 'hi' })).text();
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM wiederholungen').get().n, 1, 'erste Zeile angelegt');
    db.prepare('UPDATE wiederholungen SET faellig_am = ?').run('2020-01-01');
    kontrolle = { gestellt: 3, richtig: 3 };
    const wchat = await (await sendeJson(b, 'POST', `/api/wiederholung/${lek.id}`)).json();
    await (await sendeJson(b, 'POST', `/api/chats/${wchat.id}/nachricht`, { text: 'a' })).text();
    assert.equal(xpSumme(db), 30);
    kontrolle = null;
    for (let i = 0; i < 3; i++) {
      await (await sendeJson(b, 'POST', `/api/chats/${lchat.id}/nachricht`, { text: 'noch' })).text();
      const w2 = await (await sendeJson(b, 'POST', `/api/wiederholung/${lek.id}`)).json();
      kontrolle = { gestellt: 3, richtig: 3 };
      await (await sendeJson(b, 'POST', `/api/chats/${w2.id}/nachricht`, { text: 'a' })).text();
      kontrolle = null;
    }
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM wiederholungen').get().n, 1, 'ohne Kontrolle keine neue Zeile');
    assert.equal(xpSumme(db), 30);
  });
});

test('Review: Wiederholung braucht gestellt = 3', () => mitServer({ lauf: wiederholungsLauf({ gestellt: 2, richtig: 2 }) }, async (b, db) => {
  const chat = await wiederholungChat(b, db);
  await (await sendeJson(b, 'POST', `/api/chats/${chat.id}/nachricht`, { text: 'a' })).text();
  assert.equal(xpSumme(db), 0);
}));

test('Review: Boss ohne Boss-Eintrag 400; leeres Geschenk überschreibt nicht', async () => {
  const ohne = structuredClone(lp);
  delete ohne.kapitel[0].boss;
  const daten = mkdtempSync(join(tmpdir(), 'lern-'));
  const config = { ...ladeConfig(), port: 0, erlaubterLogin: '', datenOrdner: daten };
  const s = await starteServer({ config, db: oeffneDb(':memory:'), lp: ohne });
  try {
    const b = `http://127.0.0.1:${s.port}`;
    assert.equal((await sendeJson(b, 'POST', `/api/kapitel/${ohne.kapitel[0].id}/boss`)).status, 400);
  } finally { await s.stop(); }
  await mitServer({}, async (b, db) => {
    const id = lp.kapitel[0].id;
    await sendeJson(b, 'PUT', `/api/kapitel/${id}/geschenk`, { text: 'Кофе' });
    await sendeJson(b, 'PUT', `/api/kapitel/${id}/geschenk`, { text: '' });
    assert.equal(db.prepare('SELECT text FROM geschenke WHERE kapitel_id = ?').get(id).text, 'Кофе');
  });
});
