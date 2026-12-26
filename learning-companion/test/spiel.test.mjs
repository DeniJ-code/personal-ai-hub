import test from 'node:test';
import assert from 'node:assert/strict';
import { XP, besprechungXp, rang } from '../src/spiel/xp.mjs';
import { ortstag, pruefeZeitzone, serie } from '../src/spiel/serie.mjs';
import { rostig } from '../src/spiel/rost.mjs';
import { tempo } from '../src/spiel/tempo.mjs';
import { kapitelFertig, fortschritt } from '../src/spiel/fortschritt.mjs';

test('XP-Werte und Besprechung', () => {
  assert.deepEqual(XP, { lektion: 20, wiederholung: 30, sandbox: 50, boss: 150 });
  assert.equal(besprechungXp(2, 1), 30);
  assert.equal(besprechungXp(2, 2), 40);
  assert.equal(besprechungXp(0, 0), 20);
  assert.equal(besprechungXp(3, 0), 20);
});

test('Ränge', () => {
  assert.equal(rang(0).name, 'Trainee');
  assert.equal(rang(499).name, 'Trainee');
  assert.deepEqual(rang(499).naechster, { name: 'Junior', ab: 500 });
  assert.equal(rang(500).name, 'Junior');
  assert.equal(rang(500).ab, 500);
  assert.equal(rang(3500).name, 'Engineer');
  assert.equal(rang(9999).name, 'AI Engineer');
  assert.equal(rang(10000).name, 'AI Product Engineer');
  assert.equal(rang(10000).naechster, null);
});

test('ortstag inkl. Sommerzeit (Zone mit UTC+1/UTC+2 ausdrücklich gesetzt)', () => {
  assert.equal(ortstag('2026-12-09T22:59:00Z', 'CET'), '2026-12-09');
  assert.equal(ortstag('2026-12-09T23:01:00Z', 'CET'), '2026-12-10');
  assert.equal(ortstag('2027-03-28T22:30:00Z', 'CET'), '2027-03-29');
});

test('ortstag: ohne Angabe UTC, die Zone bestimmt den Kalendertag', () => {
  const z = '2026-12-09T23:01:00Z';
  assert.equal(ortstag(z), '2026-12-09');
  assert.equal(ortstag(z, 'UTC'), '2026-12-09');
  assert.equal(ortstag(z, 'Asia/Tokyo'), '2026-12-10');
  assert.equal(ortstag('2026-12-09T03:00:00Z', 'America/New_York'), '2026-12-08');
  assert.equal(ortstag('2026-07-09T03:30:00Z', 'America/New_York'), '2026-07-08'); // Sommerzeit: UTC−4
  assert.equal(ortstag(z, 'UTC'), '2026-12-09'); // Wechsel der Zone verändert spätere Aufrufe nicht
});

test('pruefeZeitzone: leer → UTC, ungültig → klarer Fehler', () => {
  assert.equal(pruefeZeitzone(undefined), 'UTC');
  assert.equal(pruefeZeitzone(''), 'UTC');
  assert.equal(pruefeZeitzone('Asia/Tokyo'), 'Asia/Tokyo');
  assert.throws(() => pruefeZeitzone('Mond/Krater'), /keine gültige IANA-Zeitzone/);
});

const tageAb = (start, n) => Array.from({ length: n }, (_, i) => {
  const d = new Date(Date.parse(start + 'T00:00:00Z') + i * 86400000);
  return d.toISOString().slice(0, 10);
});

test('Serie: 7 Tage = 1 Freeze', () => {
  assert.deepEqual(serie(tageAb('2026-12-01', 7), '2026-12-07'), { tage: 7, freezes: 1 });
});

test('Serie: Fehltag verbraucht Freeze, zählt nicht mit', () => {
  const tage = [...tageAb('2026-12-01', 7), '2026-12-09'];
  assert.deepEqual(serie(tage, '2026-12-09'), { tage: 8, freezes: 0 });
});

test('Serie: zwei Lücken ohne Freeze = neu', () => {
  const tage = [...tageAb('2026-12-01', 7), '2026-12-10'];
  // 8. und 9. fehlen: erster Fehltag nutzt Freeze, zweiter setzt zurück, 10. = Tag 1
  assert.deepEqual(serie(tage, '2026-12-10'), { tage: 1, freezes: 0 });
  assert.deepEqual(serie(['2026-12-01', '2026-12-04'], '2026-12-04'), { tage: 1, freezes: 0 });
});

test('Serie: max 3 Freezes, unsortiert/Duplikate, heute offen', () => {
  assert.equal(serie(tageAb('2026-11-01', 30), '2026-11-30').freezes, 3);
  assert.deepEqual(serie(['2026-12-02', '2026-12-01', '2026-12-01'], '2026-12-02'), { tage: 2, freezes: 0 });
  // heute noch nicht aktiv: Serie bleibt, kein Fehltag
  assert.deepEqual(serie(tageAb('2026-12-01', 3), '2026-12-04'), { tage: 3, freezes: 0 });
  assert.deepEqual(serie([], '2026-12-04'), { tage: 0, freezes: 0 });
});

test('Rost: 10 vs. 11 Tage', () => {
  assert.equal(rostig('2026-12-01', '2026-12-11'), false);
  assert.equal(rostig('2026-12-01', '2026-12-12'), true);
  assert.equal(rostig(null, '2026-12-12'), false);
});

const lp = {
  kapitel: [
    { id: 'a', lektionen: [
      { id: 'a1', stunden: 2, gruppe: null },
      { id: 'a2', stunden: 3, gruppe: 'g' },
      { id: 'a3', stunden: 20, gruppe: 'g' },
    ] },
    { id: 'b', lektionen: [{ id: 'b1', stunden: 5, gruppe: null }] },
  ],
};

test('kapitelFertig mit Gruppe', () => {
  const k = lp.kapitel[0];
  assert.equal(kapitelFertig(k, new Set(['a1'])), false);
  assert.equal(kapitelFertig(k, new Set(['a1', 'a3'])), true);
  assert.equal(kapitelFertig(k, new Set(['a1', 'a2', 'a3'])), true);
});

test('fortschritt ignoriert unbekannte IDs', () => {
  assert.deepEqual(fortschritt(lp, new Set(['a1', 'a3'])), [
    { kapitelId: 'a', erledigt: 2, gesamt: 2 },
    { kapitelId: 'b', erledigt: 0, gesamt: 1 },
  ]);
  const unbekannt = new Set(['gibt-es-nicht']);
  assert.deepEqual(fortschritt(lp, unbekannt)[1], { kapitelId: 'b', erledigt: 0, gesamt: 1 });
  assert.equal(kapitelFertig(lp.kapitel[1], unbekannt), false);
});

test('tempo', () => {
  // gesamt = 2 + 3 + 5 = 10 h; Hälfte der Zeit -> geplant 5 h
  assert.equal(tempo(lp, new Set(['a1', 'b1']), '2026-12-11', '2026-12-01', '2026-12-21'), 2);
  assert.equal(tempo(lp, new Set(), '2026-12-11', '2026-12-01', '2026-12-21'), -5);
  // vor Start: geplant 0; nach Ziel: geplant alles; Gruppe zählt einmal (erste Lektion: 3 h)
  assert.equal(tempo(lp, new Set(['a3']), '2026-11-01', '2026-12-01', '2026-12-21'), 3);
  assert.equal(tempo(lp, new Set(['a1']), '2027-01-01', '2026-12-01', '2026-12-21'), -8);
  // unbekannte IDs ignoriert; Rundung auf 0,5
  assert.equal(tempo(lp, new Set(['xx']), '2026-12-02', '2026-12-01', '2026-12-21'), -0.5);
});
