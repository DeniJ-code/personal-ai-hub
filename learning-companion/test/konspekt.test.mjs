import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { oeffneDb } from '../src/db.mjs';
import { ladeLernpfad } from '../src/lernpfad.mjs';
import { markiereErledigt } from '../src/api/status.mjs';
import { pruefeKonspekt } from '../src/konspekt.mjs';

const lp = ladeLernpfad(new URL('../beispiel/lernpfad.example.json', import.meta.url).pathname);

function umgebung() {
  const wurzel = mkdtempSync(join(tmpdir(), 'konspekt-'));
  const raw = join(wurzel, 'raw');
  const config = { rawOrdner: raw, datenOrdner: join(wurzel, 'daten'), auftragBin: '/x/auftrag', claudeBin: 'claude' };
  const db = oeffneDb(':memory:');
  const aufrufe = [];
  const auftraege = [];
  const lauf = async (opts) => { aufrufe.push(opts); return { text: '## Тема\nТекст', sessionId: 's', fehler: null }; };
  const auftrag = async (...a) => { auftraege.push(a); };
  return { raw, config, db, aufrufe, auftraege, lauf, auftrag };
}
const erledigeKapitel = (db, k, ausser = []) => {
  for (const l of k.lektionen) if (!ausser.includes(l.id)) markiereErledigt({ db, lp, id: l.id });
};
const dateien = (raw) => (existsSync(raw) ? readdirSync(raw) : []);

test('fertiges Kapitel: genau eine Datei, ein Auftrag, Eintrag; zweiter Lauf nichts', async () => {
  const e = umgebung();
  const k = lp.kapitel[0];
  e.db.prepare("INSERT INTO gedaechtnis (lektion_id, art, text, zeit) VALUES (?, 'luecke', 'Lücke-XYZ', 'z')").run(k.lektionen[0].id);
  erledigeKapitel(e.db, k);
  const name = await pruefeKonspekt({ db: e.db, lp, config: e.config, lauf: e.lauf, auftrag: e.auftrag });
  const d = dateien(e.raw);
  assert.equal(d.length, 1);
  assert.equal(name, d[0]);
  assert.match(d[0], new RegExp(`^\\d{4}-\\d{2}-\\d{2}-lernpfad-${k.id}\\.md$`));
  const inhalt = readFileSync(join(e.raw, d[0]), 'utf8');
  assert.match(inhalt, new RegExp(`^---\\ntitle: "Конспект: ${k.titel}"\\nupdated: \\d{4}-\\d{2}-\\d{2}\\ntags: \\[typ/rohquelle, lernpfad\\]\\n---\\n`));
  assert.match(inhalt, /Текст/);
  assert.equal(e.auftraege.length, 1);
  assert.equal(e.auftraege[0][0], 'obsidian');
  assert.ok(e.auftraege[0][1].includes(d[0]));
  assert.equal(e.db.prepare('SELECT count(*) n FROM konspekte').get().n, 1);
  // Prompt enthält Material, Lauf ohne Lesewerkzeuge
  assert.ok(e.aufrufe[0].text.includes('Lücke-XYZ'));
  assert.ok(e.aufrufe[0].text.includes(k.lektionen[0].titel));
  assert.deepEqual(e.aufrufe[0].verboten, ['Read', 'Grep', 'Glob']);
  assert.match(e.aufrufe[0].cwd, /arbeit[\\/]konspekt-/);
  assert.equal(await pruefeKonspekt({ db: e.db, lp, config: e.config, lauf: e.lauf, auftrag: e.auftrag }), null);
  assert.equal(dateien(e.raw).length, 1);
  assert.equal(e.aufrufe.length, 1);
});

test('unfertiges Kapitel: nichts', async () => {
  const e = umgebung();
  const k = lp.kapitel[0];
  erledigeKapitel(e.db, k, [k.lektionen.at(-1).id]);
  assert.equal(await pruefeKonspekt({ db: e.db, lp, config: e.config, lauf: e.lauf, auftrag: e.auftrag }), null);
  assert.equal(e.aufrufe.length, 0);
});

test('Gruppen-Kapitel mit nur einer Alternative zählt', async () => {
  const e = umgebung();
  const k = lp.kapitel.find((x) => x.lektionen.some((l) => l.gruppe));
  assert.ok(k);
  const gruppe = k.lektionen.find((l) => l.gruppe).gruppe;
  const zweite = k.lektionen.filter((l) => l.gruppe === gruppe).slice(1).map((l) => l.id);
  assert.ok(zweite.length > 0);
  erledigeKapitel(e.db, k, zweite);
  await pruefeKonspekt({ db: e.db, lp, config: e.config, lauf: e.lauf, auftrag: e.auftrag });
  assert.equal(dateien(e.raw).length, 1);
});

test('Lauf-Fehler: keine Datei, kein Eintrag; später erneut versuchbar', async () => {
  const e = umgebung();
  erledigeKapitel(e.db, lp.kapitel[0]);
  const schlecht = async () => ({ text: '', sessionId: null, fehler: 'timeout' });
  assert.equal(await pruefeKonspekt({ db: e.db, lp, config: e.config, lauf: schlecht, auftrag: e.auftrag }), null);
  assert.equal(dateien(e.raw).length, 0);
  assert.equal(e.db.prepare('SELECT count(*) n FROM konspekte').get().n, 0);
  assert.equal(e.auftraege.length, 0);
  assert.ok(await pruefeKonspekt({ db: e.db, lp, config: e.config, lauf: e.lauf, auftrag: e.auftrag }));
  assert.equal(dateien(e.raw).length, 1);
});

test('gleichzeitige Prüfungen: nur ein Konspekt', async () => {
  const e = umgebung();
  erledigeKapitel(e.db, lp.kapitel[0]);
  const langsam = async (o) => { await new Promise((r) => setTimeout(r, 30)); return e.lauf(o); };
  const p = { db: e.db, lp, config: e.config, lauf: langsam, auftrag: e.auftrag };
  await Promise.all([pruefeKonspekt(p), pruefeKonspekt(p)]);
  assert.equal(e.aufrufe.length, 1);
  assert.equal(dateien(e.raw).length, 1);
  assert.equal(e.auftraege.length, 1);
});

test('vorhandene Datei wird nie überschrieben (-2)', async () => {
  const e = umgebung();
  const k = lp.kapitel[0];
  erledigeKapitel(e.db, k);
  await pruefeKonspekt({ db: e.db, lp, config: e.config, lauf: e.lauf, auftrag: e.auftrag });
  const erste = dateien(e.raw)[0];
  e.db.exec('DELETE FROM konspekte');
  writeFileSync(join(e.raw, erste), 'ALT');
  const name = await pruefeKonspekt({ db: e.db, lp, config: e.config, lauf: e.lauf, auftrag: e.auftrag });
  assert.equal(readFileSync(join(e.raw, erste), 'utf8'), 'ALT');
  assert.equal(name, erste.replace('.md', '-2.md'));
});

test('Auftrag schlägt fehl: Eintrag trotzdem gespeichert', async () => {
  const e = umgebung();
  erledigeKapitel(e.db, lp.kapitel[0]);
  const kaputt = async () => { throw new Error('boom'); };
  const log = [];
  const name = await pruefeKonspekt({ db: e.db, lp, config: e.config, lauf: e.lauf, auftrag: kaputt, log: (m) => log.push(m) });
  assert.ok(name);
  assert.equal(e.db.prepare('SELECT count(*) n FROM konspekte').get().n, 1);
  assert.ok(log.length > 0);
});

test('markiereErledigt meldet nur die erste Erledigung (onNeu)', () => {
  const e = umgebung();
  let n = 0;
  const id = lp.kapitel[0].lektionen[0].id;
  markiereErledigt({ db: e.db, lp, id, onNeu: () => n++ });
  markiereErledigt({ db: e.db, lp, id, onNeu: () => n++ });
  assert.equal(n, 1);
});

test('Serverstart: fertiges Kapitel ohne Konspekt wird nachgeholt (konspektBeimStart)', async () => {
  const { starteServer } = await import('../src/server.mjs');
  const e = umgebung();
  const k = lp.kapitel[0];
  erledigeKapitel(e.db, k);
  const wartend = [];
  const s = await starteServer({ config: { ...e.config, port: 0, erlaubterLogin: '' }, db: e.db, lp, lauf: e.lauf, auftrag: e.auftrag, konspektFertig: (p) => wartend.push(p), konspektBeimStart: true });
  try {
    await Promise.all(wartend);
    assert.equal(dateien(e.raw).length, 1);
    assert.equal(e.db.prepare('SELECT count(*) n FROM konspekte').get().n, 1);
    assert.equal(e.aufrufe[0].werkzeuge, '');
  } finally { await s.stop(); }
});
