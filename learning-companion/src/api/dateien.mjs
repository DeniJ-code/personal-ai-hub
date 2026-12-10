// Uploads (Materialien) und Sprachaufnahmen. Multipart ohne npm: kleiner Parser für genau eine Datei.
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join, basename, extname } from 'node:path';

export const MAX_BYTES = 20 * 1024 * 1024;
const ERLAUBT = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.pdf': 'application/pdf', '.txt': 'text/plain', '.md': 'text/markdown',
};

// Liest den Body, zählt mit und hört bei Überschreitung auf zu puffern (Rest wird nur verworfen).
export async function leseBody(req, limit = MAX_BYTES) {
  const teile = [];
  let groesse = 0, zuGross = false;
  for await (const t of req) {
    groesse += t.length;
    if (groesse > limit) { zuGross = true; teile.length = 0; continue; }
    if (!zuGross) teile.push(t);
  }
  if (zuGross) throw Object.assign(new Error('Файл слишком большой (максимум 20 МБ)'), { status: 413 });
  return Buffer.concat(teile);
}

// Gibt { name, inhalt } der ersten Datei-Teilstelle zurück oder null.
export function parseMultipart(body, contentType) {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType ?? '');
  if (!m) return null;
  const grenze = Buffer.from('--' + (m[1] ?? m[2]).trim());
  let pos = body.indexOf(grenze);
  while (pos >= 0) {
    const start = pos + grenze.length;
    if (body.subarray(start, start + 2).toString() === '--') return null;
    const kopfEnde = body.indexOf('\r\n\r\n', start);
    if (kopfEnde < 0) return null;
    const kopf = body.subarray(start, kopfEnde).toString('utf8');
    const naechste = body.indexOf(Buffer.concat([Buffer.from('\r\n'), grenze]), kopfEnde + 4);
    if (naechste < 0) return null;
    const dn = /content-disposition:[^\r\n]*filename\*?=(?:UTF-8'')?(?:"([^"]*)"|([^;\r\n]+))/i.exec(kopf);
    if (dn) {
      let name = dn[1] ?? dn[2];
      try { if (/filename\*=/i.test(kopf)) name = decodeURIComponent(name); } catch { /* roh lassen */ }
      return { name, inhalt: body.subarray(kopfEnde + 4, naechste) };
    }
    pos = naechste + 2;
  }
  return null;
}

export const ENDUNG_AUDIO = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a' }; // mp4: Safari/iPhone

export const arbeitsOrdner = (config, chatId) => join(config.datenOrdner, 'arbeit', String(chatId));

// Upload speichern: Datei liegt im Arbeitsordner des Chats (dort darf der Assistent sie lesen).
export async function speichereUpload({ config, db, req, chatId }) {
  const chat = db.prepare('SELECT id, lektion_id FROM chats WHERE id = ?').get(chatId);
  if (!chat) throw Object.assign(new Error('Разговор не найден'), { status: 404 });
  const typ = String(req.headers['content-type'] ?? '');
  if (!/^multipart\/form-data/i.test(typ)) throw Object.assign(new Error('Ожидается multipart'), { status: 400 });
  const body = await leseBody(req, MAX_BYTES + 8192);
  const teil = parseMultipart(body, typ);
  if (!teil) throw Object.assign(new Error('Файл не найден в запросе'), { status: 400 });
  if (teil.inhalt.length > MAX_BYTES) throw Object.assign(new Error('Файл слишком большой (максимум 20 МБ)'), { status: 413 });
  const name = basename(teil.name.replace(/\\/g, '/')).replace(/\p{Cc}/gu, '').slice(0, 120) || 'datei';
  const endung = extname(name).toLowerCase();
  const mime = ERLAUBT[endung];
  if (!mime) throw Object.assign(new Error('Тип файла не поддерживается (png, jpg, webp, pdf, txt, md)'), { status: 415 });
  const ordner = arbeitsOrdner(config, chat.id);
  mkdirSync(ordner, { recursive: true });
  const sicher = name.replace(/[^\p{L}\p{N}._-]+/gu, '_');
  const datei = join(ordner, `${Date.now()}-${sicher}`);
  writeFileSync(datei, teil.inhalt);
  const r = db.prepare('INSERT INTO materialien (chat_id, lektion_id, datei, name, mime, zeit) VALUES (?, ?, ?, ?, ?, ?)')
    .run(chat.id, chat.lektion_id ?? null, datei, name, mime, new Date().toISOString());
  return { id: Number(r.lastInsertRowid), name };
}

// Sprachaufnahme -> Text. transkribiere: async (dateipfad) => text (in Tests ersetzt).
export async function verarbeiteSprache({ config, req, transkribiere }) {
  const typ = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
  if (!ENDUNG_AUDIO[typ]) throw Object.assign(new Error('Ожидается audio/webm, audio/ogg или audio/mp4'), { status: 415 });
  const body = await leseBody(req, MAX_BYTES);
  if (body.length < 1024) throw Object.assign(new Error('Запись пустая'), { status: 400 });
  const ordner = join(config.datenOrdner, 'tmp');
  mkdirSync(ordner, { recursive: true });
  const datei = join(ordner, `aufnahme-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ENDUNG_AUDIO[typ]}`);
  writeFileSync(datei, body);
  try {
    const text = String(await transkribiere(datei)).trim();
    if (!text) throw new Error('leer');
    return { text };
  } catch {
    throw Object.assign(new Error('Не удалось распознать запись'), { status: 502 });
  } finally {
    rmSync(datei, { force: true });
  }
}
