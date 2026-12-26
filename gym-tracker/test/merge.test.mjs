import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, merge, normalize } from '../public/shared.js';

test('Plan: jüngere Änderung pro Tag gewinnt', () => {
  const a = emptyState(), b = emptyState();
  a.plan.u1[0].name = 'A'; a.planTs.u1 = 10;
  b.plan.u1[0].name = 'B'; b.planTs.u1 = 20;
  b.plan.l1[0].name = 'Bl'; b.planTs.l1 = 5;
  const m = merge(a, b);
  assert.equal(m.plan.u1[0].name, 'B');
  assert.equal(m.plan.l1[0].name, 'Bl');
});
test('Verlauf: Vereinigung ohne Doppelte', () => {
  const a = emptyState(), b = emptyState();
  a.history = [{ id: 1, dayId: 'u1', start: 1, end: 2, ex: {} }];
  b.history = [{ id: 1, dayId: 'u1', start: 1, end: 2, ex: {} }, { id: 2, dayId: 'l1', start: 3, end: 4, ex: {} }];
  assert.equal(merge(a, b).history.length, 2);
});
test('Sitzung: jüngere gewinnt; beendete wird nicht wiederbelebt', () => {
  const a = emptyState(), b = emptyState();
  b.session = { dayId: 'u1', start: 100, ex: {}, rest: null }; b.sessionTs = 50;
  a.history = [{ id: 9, dayId: 'u1', start: 100, end: 200, ex: {} }]; a.session = null; a.sessionTs = 60;
  const m = merge(a, b);
  assert.equal(m.session, null);
  b.sessionTs = 70; // veraltetes Gerät mit neuerem Zeitstempel: trotzdem nicht wiederbeleben
  assert.equal(merge(a, b).session, null);
});
test('normalize: Müll wird abgelehnt', () => {
  assert.equal(normalize(null), null);
  assert.equal(normalize({}), null);
  assert.ok(normalize(emptyState()));
});
import { addVideos } from '../public/shared.js';
test('Videos: nur leere Felder, nur einmal', () => {
  const s = emptyState();
  s.videosV = 0;
  s.plan.u1.forEach((e) => { e.video = ''; });
  s.plan.u1[1].video = 'eigener-link';
  assert.equal(addVideos(s, 1000), true);
  assert.match(s.plan.u1[0].video, /youtube\.com\/watch\?v=THSFzwAqYgk/);
  assert.equal(s.plan.u1[1].video, 'eigener-link');
  assert.ok(s.planTs.u1 >= 1000);
  assert.equal(addVideos(s), false);
  assert.equal(Object.values(emptyState().plan).flat().filter((e) => !e.video).length, 0);
});
test('Verlauf: gelöschtes Training bleibt gelöscht, auch wenn die Gegenseite es noch hat', () => {
  const a = emptyState(), b = emptyState();
  const h = { id: 5, dayId: 'u1', start: 1, end: 2, ex: {} };
  b.history = [h];
  a.deleted = ['5'];
  const m = merge(a, b);
  assert.equal(m.history.length, 0);
  assert.deepEqual(m.deleted, ['5']);
  assert.equal(normalize({ ...b, deleted: ['5'] }).history.length, 0);
});
