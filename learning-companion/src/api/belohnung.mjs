// Belohnungen: Geschenk je Kapitel, Boss-Projekt (Trophäe, +150 XP einmal), Trophäen-Liste.
import { XP } from '../spiel/xp.mjs';

const fehler = (status, text) => Object.assign(new Error(text), { status });

function findeKapitel(lp, id) {
  const k = lp.kapitel.find((x) => x.id === id);
  if (!k) throw fehler(404, 'Глава не найдена');
  return k;
}

// Nur https://github.com/… ohne Zugangsdaten; leer/fehlend = kein Link.
export function pruefeGithubUrl(wert) {
  if (wert === undefined || wert === null || wert === '') return null;
  if (typeof wert !== 'string' || wert.length > 300) throw fehler(400, 'Нужна ссылка вида https://github.com/…');
  let u;
  try { u = new URL(wert); } catch { throw fehler(400, 'Нужна ссылка вида https://github.com/…'); }
  if (u.protocol !== 'https:' || u.hostname !== 'github.com' || u.username || u.password || u.port) {
    throw fehler(400, 'Нужна ссылка вида https://github.com/…');
  }
  return u.href;
}

// Leerer Text = übersprungen (wird gespeichert, damit nicht erneut gefragt wird).
export function speichereGeschenk({ db, lp, kapitelId, text }) {
  findeKapitel(lp, kapitelId);
  if (typeof text !== 'string') throw fehler(400, 'Неверный запрос');
  const t = text.trim().slice(0, 200);
  // Leerer Text markiert nur "übersprungen" und überschreibt kein vorhandenes Geschenk
  const sql = t ? 'INSERT INTO geschenke (kapitel_id, text) VALUES (?, ?) ON CONFLICT(kapitel_id) DO UPDATE SET text = excluded.text'
    : 'INSERT OR IGNORE INTO geschenke (kapitel_id, text) VALUES (?, ?)';
  db.prepare(sql).run(kapitelId, t);
  return { ok: true };
}

// Boss geschafft: XP und Datum nur beim ersten Mal; ein später nachgereichter Link wird gespeichert.
export function markiereBoss({ db, lp, kapitelId, githubUrl, jetzt = new Date() }) {
  findeKapitel(lp, kapitelId);
  if (!findeKapitel(lp, kapitelId).boss) throw fehler(400, 'В этой главе нет босса');
  const url = pruefeGithubUrl(githubUrl);
  const zeit = jetzt.toISOString();
  db.exec('BEGIN');
  try {
    const neu = db.prepare('INSERT OR IGNORE INTO trophaeen (kapitel_id, github_url, erhalten_am) VALUES (?, ?, ?)').run(kapitelId, url, zeit).changes > 0;
    if (neu) db.prepare('INSERT INTO xp (zeit, art, punkte, bezug) VALUES (?, ?, ?, ?)').run(zeit, 'boss', XP.boss, kapitelId);
    else if (url) db.prepare('UPDATE trophaeen SET github_url = ? WHERE kapitel_id = ?').run(url, kapitelId);
    db.exec('COMMIT');
    return { ok: true, xp: neu ? XP.boss : 0 };
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export function listeTrophaeen({ db, lp }) {
  const t = new Map(db.prepare('SELECT kapitel_id, github_url, erhalten_am FROM trophaeen').all().map((z) => [z.kapitel_id, z]));
  return lp.kapitel.map((k, i) => ({
    kapitelId: k.id, nr: i + 1, titel: k.titel,
    boss: k.boss?.titel ?? null, beschreibung: k.boss?.beschreibung ?? null,
    erledigtAm: t.get(k.id)?.erhalten_am ?? null, githubUrl: t.get(k.id)?.github_url ?? null,
  }));
}

// true, wenn die Route hier behandelt wurde.
export async function behandleBelohnungRoute({ db, lp, leseJson, json }, req, res, pfad) {
  const m = req.method;
  if (pfad === '/api/trophaeen' && m === 'GET') { json(res, 200, listeTrophaeen({ db, lp })); return true; }
  const g = pfad.match(/^\/api\/kapitel\/([^/]+)\/geschenk$/);
  if (g && m === 'PUT') { json(res, 200, speichereGeschenk({ db, lp, kapitelId: g[1], text: (await leseJson(req)).text })); return true; }
  const bo = pfad.match(/^\/api\/kapitel\/([^/]+)\/boss$/);
  if (bo && m === 'POST') { json(res, 200, markiereBoss({ db, lp, kapitelId: bo[1], githubUrl: (await leseJson(req)).githubUrl })); return true; }
  return false;
}
