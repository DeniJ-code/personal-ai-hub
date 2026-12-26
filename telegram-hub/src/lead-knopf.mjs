// Status-Knöpfe der Lead-Radar-Nachrichten (callback_data "ld:<status>:<kurz>").
import { mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

// Status-Namen und Knöpfe leben hier (geschützter Ordner); lead-radar importiert sie von hier.
export const STATUS = {
  gesendet: "✉️ Откликнулся",
  antwort: "💬 Ответили",
  auftrag: "✅ Заказ",
  nein: "❌ Не то",
};

/** Zwei Zeilen à zwei Knöpfe; der aktuelle Status bekommt „• “ davor. */
export function knoepfe(kurz, aktuell) {
  const k = (s) => ({
    text: (s === aktuell ? "• " : "") + STATUS[s],
    callback_data: `ld:${s}:${kurz}`,
  });
  return { inline_keyboard: [[k("gesendet"), k("antwort")], [k("auftrag"), k("nein")]] };
}

/** callback_data "ld:<status>:<kurz>" lesen; kaputt → null. */
export function parseKnopf(data) {
  const [, status, ...rest] = String(data || "").split(":");
  const kurz = rest.join(":");
  return status && kurz ? { status, kurz } : null;
}

export const STATUS_PFAD = fileURLToPath(new URL("../../lead-radar/daten/status.json", import.meta.url));

/** Speichert { "<kurz>": { status, zeit } } atomar. Unbekannter Status → nichts schreiben. */
export function setzeStatus(statusPfad, kurz, status, jetzt = new Date()) {
  if (!Object.hasOwn(STATUS, status)) return { ok: false, text: "Unbekannter Knopf" };
  let daten = {};
  try { daten = JSON.parse(readFileSync(statusPfad, "utf8")); } catch { /* neu anlegen */ }
  daten[kurz] = { status, zeit: jetzt.toISOString() };
  mkdirSync(dirname(statusPfad), { recursive: true });
  const tmp = `${statusPfad}.tmp`;
  writeFileSync(tmp, JSON.stringify(daten, null, 2));
  renameSync(tmp, statusPfad);
  return { ok: true, text: STATUS[status] };
}

/** Knopfdruck: Status speichern, Knöpfe der Nachricht neu zeichnen, Antworttext zurückgeben. */
export async function leadKnopf(cb) {
  const p = parseKnopf(cb.data);
  if (!p) return "Unbekannter Knopf";
  const { status, kurz } = p;
  const r = setzeStatus(STATUS_PFAD, kurz, status);
  if (!r.ok) return r.text;
  const { api, CHAT_ID } = await import("./zentrale.mjs");
  await api("editMessageReplyMarkup", {
    chat_id: CHAT_ID, message_id: cb.message.message_id, reply_markup: knoepfe(kurz, status),
  }).catch(() => {});
  return r.text;
}
