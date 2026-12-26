// Gemeinsame Bausteine: Topics, Ruhezeit, Senden, Überblick-Zeilen, Ereignis-Protokoll.
import { readFileSync, writeFileSync, appendFileSync, mkdirSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { api, ENV, APP } from "./telegram.mjs";
import { ortszeit as ortszeitIn, pruefeZeitzone } from "./zeit.mjs";

export { api, ENV, APP };

export const CHAT_ID = ENV.CHAT_ID;
export const OWNER = Number(ENV.OWNER_USER_ID);

// Laufzeit-Daten (nicht im Git).
export const STATE = process.env.STATE_DIR || join(homedir(), ".local/state/telegram-zentrale");

// Topics (thread_ids) stehen nur in config/topics.json.
export const TOPICS = JSON.parse(readFileSync(join(APP, "config/topics.json"), "utf8"));

// ---------- Zeit (Zeitzone des Bots: ZEITZONE in .env, ohne Angabe UTC) ----------
export const ZEITZONE = (() => {
  try { return pruefeZeitzone(ENV.ZEITZONE); } catch (e) { console.error(`FEHLER: ${e.message}`); process.exit(1); }
})();
export function ortszeit(datum = new Date()) {
  return ortszeitIn(datum, ZEITZONE);
}

// Ruhezeit 23:00–07:30: Nachrichten kommen ohne Ton.
export function ruhezeit(datum = new Date()) {
  const { hhmm } = ortszeit(datum);
  return hhmm >= "23:00" || hhmm < "07:30";
}

// ---------- Topics ----------
export function topic(schluessel) {
  const t = TOPICS[schluessel];
  if (!t) throw new Error(`Unbekanntes Topic: ${schluessel} (möglich: ${Object.keys(TOPICS).join(", ")})`);
  return { schluessel, ...t };
}

// /deaktivieren, /aktivieren (seit 10.12.2026): Ein deaktiviertes Topic antwortet nicht im Chat,
// Selbststarts fallen aus, Skripte prüfen es mit bin/topic-aktiv. Aufträge aus dem Terminal (bin/auftrag) laufen weiter.
// Gemerkt in STATE/deaktiviert.json: { "<topic>": "<seit>" }.
export const NICHT_ABSCHALTBAR = ["zentrale", "ueberblick"];
export function istAktiv(schluessel) {
  return !lade("deaktiviert.json", {})[schluessel];
}
export function setzeAktiv(schluessel, aktiv) {
  const d = lade("deaktiviert.json", {});
  if (aktiv) delete d[schluessel];
  else d[schluessel] = ortszeit().tag;
  speichere("deaktiviert.json", d);
}

export function topicVonThread(threadId) {
  for (const [schluessel, t] of Object.entries(TOPICS)) {
    if (t.general && !threadId) return { schluessel, ...t };
    if (t.thread_id && t.thread_id === threadId) return { schluessel, ...t };
  }
  return null;
}

function threadParam(t) {
  return t.general ? {} : { message_thread_id: t.thread_id };
}

export function link(t, messageId) {
  const intern = String(CHAT_ID).replace(/^-100/, "");
  return t.general
    ? `https://t.me/c/${intern}/${messageId}`
    : `https://t.me/c/${intern}/${t.thread_id}/${messageId}`;
}

// ---------- Senden ----------
const GRENZE = 4000; // Telegram erlaubt 4096 Zeichen pro Nachricht

export function teile(text) {
  const teile = [];
  let rest = text;
  while (rest.length > GRENZE) {
    let schnitt = rest.lastIndexOf("\n", GRENZE);
    if (schnitt < GRENZE / 2) schnitt = GRENZE;
    teile.push(rest.slice(0, schnitt));
    rest = rest.slice(schnitt).replace(/^\n+/, "");
  }
  if (rest.trim()) teile.push(rest);
  return teile;
}

// Markdown-Reste (vor allem von Claude) in echte Telegram-Formatierung umwandeln.
// Ohne das zeigt Telegram die Backticks als Zeichen an, und am Handy kleben sie
// wie Akzente auf den Buchstaben („ṡudo“). Ergebnis: ```Block``` → pre,
// `Code` → code (antippen = kopieren), **fett** → bold. Unpaarige Zeichen bleiben stehen.
// Offsets zählt Telegram in UTF-16 – genau wie JavaScript-Strings.
export function formatiere(roh) {
  const muster = /```(?:[\w+-]*\n)?([\s\S]*?)```|`([^`\n]+)`|\*\*([^*\n]+)\*\*/g;
  const entities = [];
  let text = "", pos = 0, m;
  while ((m = muster.exec(roh))) {
    const [inhalt, type] =
      m[1] !== undefined ? [m[1].replace(/\n$/, ""), "pre"] : m[2] !== undefined ? [m[2], "code"] : [m[3], "bold"];
    text += roh.slice(pos, m.index);
    if (inhalt.trim()) entities.push({ type, offset: text.length, length: inhalt.length });
    text += inhalt;
    pos = m.index + m[0].length;
  }
  text += roh.slice(pos);
  return entities.length ? { text, entities } : { text: roh };
}

// sendMessage/editMessageText mit Formatierung; lehnt Telegram die Formatierung ab, kommt der Rohtext.
export async function mitFormat(methode, felder, text) {
  try {
    return await api(methode, { ...felder, ...formatiere(text) });
  } catch (e) {
    if (!/entit|parse/i.test(String(e.message))) throw e;
    return api(methode, { ...felder, text });
  }
}

// Schickt Text (bei Bedarf in Teilen) ins Topic. Gibt die ID der ersten Nachricht zurück.
export async function sende(t, text, { laut = false, extra = {} } = {}) {
  let erste = null;
  for (const stueck of teile(text)) {
    const r = await mitFormat("sendMessage", {
      chat_id: CHAT_ID,
      disable_notification: !laut || ruhezeit(),
      link_preview_options: { is_disabled: true },
      ...threadParam(t),
      ...extra,
    }, stueck);
    erste ??= r.message_id;
  }
  return erste;
}

export async function sendeDatei(t, pfad, beschriftung = "") {
  const form = new FormData();
  form.append("chat_id", String(CHAT_ID));
  if (!t.general) form.append("message_thread_id", String(t.thread_id));
  form.append("disable_notification", String(ruhezeit()));
  if (beschriftung) form.append("caption", beschriftung.slice(0, 1000));
  const name = pfad.split("/").pop();
  form.append("document", new Blob([readFileSync(pfad)]), name);
  const antwort = await fetch(`https://api.telegram.org/bot${ENV.TELEGRAM_TOKEN}/sendDocument`, {
    method: "POST",
    body: form,
  });
  const json = await antwort.json();
  if (!json.ok) throw new Error(`sendDocument: ${json.description}`);
  return json.result.message_id;
}

// Datei aus Telegram herunterladen (max. 20 MB, Grenze der Bot-API). Gibt den lokalen Pfad zurück.
export async function ladeDatei(fileId, ordner, name) {
  const info = await api("getFile", { file_id: fileId });
  const antwort = await fetch(`https://api.telegram.org/file/bot${ENV.TELEGRAM_TOKEN}/${info.file_path}`);
  if (!antwort.ok) throw new Error(`Download fehlgeschlagen (${antwort.status})`);
  mkdirSync(ordner, { recursive: true, mode: 0o700 });
  const sauber = (name || info.file_path.split("/").pop()).replace(/[^\w.\-äöüÄÖÜß ]+/g, "_").slice(-80);
  const pfad = join(ordner, `${ortszeit().tag}_${Date.now().toString(36)}_${sauber}`);
  writeFileSync(pfad, Buffer.from(await antwort.arrayBuffer()), { mode: 0o600 });
  return pfad;
}

// Eingangsordner für Dateien eines Topics
export function eingang(t) {
  return join(STATE, `eingang/${t.schluessel}`);
}

// ---------- Überblick ----------
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// Eine Zeile im 👁️ Überblick: "19:04 🏷️ Angebote: Lauf fertig → Link". Nur DASS, keine Inhalte.
// Im 👁️ Überblick erscheint nur Wesentliches: Fehler (❗) und Ereignisse mit wichtig: true
// (z. B. Wochenbericht, Bot-Neustart). Routine wie Antworten, Freigaben,
// /clear oder Erinnerungen landet nur im Protokoll (Abendbilanz/Morgenübersicht sehen alles).
export async function ueberblick(quelle, ereignis, { fehler = false, messageId = null, wichtig = false } = {}) {
  if (!fehler && !wichtig) {
    protokolliere({ quelle, ereignis, fehler, messageId });
    return;
  }
  const u = topic("ueberblick");
  const { hhmm } = ortszeit();
  const q = quelle ? topic(quelle) : null;
  const text = ereignis;
  let zeile = `${hhmm} ${fehler ? "❗ " : ""}${q ? `${esc(q.name)}: ` : ""}${esc(text)}`;
  if (q && messageId) zeile += ` → <a href="${link(q, messageId)}">ansehen</a>`;
  await api("sendMessage", {
    chat_id: CHAT_ID,
    message_thread_id: u.thread_id,
    text: zeile,
    parse_mode: "HTML",
    disable_notification: !fehler || ruhezeit(),
    link_preview_options: { is_disabled: true },
  });
  protokolliere({ quelle, ereignis: text, fehler, messageId });
}

// ---------- Ereignis-Protokoll (für Abendbilanz und Morgenübersicht) ----------
export function protokolliere(eintrag) {
  try {
    mkdirSync(STATE, { recursive: true });
    appendFileSync(
      join(STATE, "ereignisse.jsonl"),
      JSON.stringify({ zeit: new Date().toISOString(), ...eintrag }) + "\n"
    );
  } catch (e) {
    console.error(`Warnung: Ereignis nicht gespeichert (${e.message})`);
  }
}

export function ereignisseVon(tag) {
  const pfad = join(STATE, "ereignisse.jsonl");
  if (!existsSync(pfad)) return [];
  return readFileSync(pfad, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((z) => {
      try { return JSON.parse(z); } catch { return null; }
    })
    .filter((e) => e && ortszeit(new Date(e.zeit)).tag === tag);
}

// Protokoll kürzen (nachts um 04:00): nur die letzten `tage` Tage behalten, damit die Datei nicht endlos wächst.
export function kuerzeProtokoll(tage = 60) {
  const pfad = join(STATE, "ereignisse.jsonl");
  if (!existsSync(pfad)) return;
  try {
    const grenze = Date.now() - tage * 864e5;
    const zeilen = readFileSync(pfad, "utf8").split("\n").filter(Boolean);
    const behalten = zeilen.filter((z) => { try { return new Date(JSON.parse(z).zeit).getTime() >= grenze; } catch { return false; } });
    if (behalten.length < zeilen.length) writeFileSync(pfad, behalten.map((z) => z + "\n").join(""));
  } catch (e) {
    console.error(`Warnung: Protokoll nicht gekürzt (${e.message})`);
  }
}

// ---------- kleiner JSON-Speicher ----------
export function lade(name, standard) {
  const pfad = join(STATE, name);
  try { return JSON.parse(readFileSync(pfad, "utf8")); } catch { return standard; }
}
export function speichere(name, wert) {
  const pfad = join(STATE, name);
  mkdirSync(dirname(pfad), { recursive: true, mode: 0o700 });
  writeFileSync(pfad, JSON.stringify(wert, null, 2));
}
