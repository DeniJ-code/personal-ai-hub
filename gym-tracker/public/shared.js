// Gemeinsam für Server und Browser: Zustand + Zusammenführen (Merge)
import { DAYS, SEED_PLAN, VIDEOS, VIDEOS_VERSION } from './seed.js';

export const DAY_IDS = DAYS.map((d) => d.id);
const clone = (o) => JSON.parse(JSON.stringify(o));

export function emptyState() {
  const planTs = {};
  DAY_IDS.forEach((id) => { planTs[id] = 0; });
  return { v: 1, plan: clone(SEED_PLAN), planTs, history: [], deleted: [], session: null, sessionTs: 0, videosV: VIDEOS_VERSION };
}

/* Prüft/bereinigt einen Zustand von außen. Gibt null zurück, wenn er unbrauchbar ist. */
export function normalize(s) {
  if (!s || typeof s !== 'object' || !s.plan || typeof s.plan !== 'object') return null;
  const out = emptyState();
  DAY_IDS.forEach((id) => {
    if (Array.isArray(s.plan[id])) {
      out.plan[id] = s.plan[id].slice(0, 60);
      out.planTs[id] = Number(s.planTs && s.planTs[id]) || 0;
    }
  });
  out.history = Array.isArray(s.history) ? s.history.filter((h) => h && h.id != null && DAY_IDS.includes(h.dayId)).slice(-5000) : [];
  out.session = s.session && typeof s.session === 'object' && DAY_IDS.includes(s.session.dayId) ? s.session : null;
  out.sessionTs = Number(s.sessionTs) || 0;
  out.videosV = Number(s.videosV) || 0;
  out.deleted = Array.isArray(s.deleted) ? s.deleted.map(String).slice(-5000) : [];
  out.history = out.history.filter((h) => !out.deleted.includes(String(h.id)));
  return out;
}

/* a = lokal, b = Gegenseite. Pro Tag gewinnt die jüngere Plan-Änderung, Verlauf = Vereinigung, Sitzung: jüngere gewinnt. */
export function merge(a, b) {
  const out = emptyState();
  DAY_IDS.forEach((id) => {
    const ta = a.planTs[id] || 0, tb = b.planTs[id] || 0;
    const pick = ta >= tb ? a : b;
    out.plan[id] = clone(pick.plan[id]);
    out.planTs[id] = Math.max(ta, tb);
  });
  const byId = new Map();
  [...b.history, ...a.history].forEach((h) => byId.set(String(h.id), h));
  out.deleted = [...new Set([...(a.deleted || []), ...(b.deleted || [])])];
  out.history = [...byId.values()].filter((h) => !out.deleted.includes(String(h.id))).sort((x, y) => x.end - y.end);
  const sa = a.sessionTs || 0, sb = b.sessionTs || 0;
  const ps = sa >= sb ? a : b;
  out.session = ps.session ? clone(ps.session) : null;
  out.sessionTs = Math.max(sa, sb);
  out.videosV = Math.max(a.videosV || 0, b.videosV || 0);
  // Eine Sitzung, die schon im Verlauf steht (beendet), wird nicht wiederbelebt
  if (out.session && out.history.some((h) => h.start === out.session.start)) out.session = null;
  return out;
}

export function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

/* Einmalig: Videos in einen bestehenden Plan nachtragen (nur leere Felder). Gibt true zurück, wenn etwas geändert wurde. */
export function addVideos(s, now = Date.now()) {
  if ((s.videosV || 0) >= VIDEOS_VERSION) return false;
  DAY_IDS.forEach((d) => {
    let changed = false;
    (s.plan[d] || []).forEach((e) => { if (!e.video && VIDEOS[e.id]) { e.video = VIDEOS[e.id]; changed = true; } });
    if (changed) s.planTs[d] = Math.max(now, (s.planTs[d] || 0) + 1);
  });
  s.videosV = VIDEOS_VERSION;
  return true;
}
