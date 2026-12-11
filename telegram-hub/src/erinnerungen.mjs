// Erinnerungen: feste aus config/erinnerungen.json + einmalige/verschobene aus dem State.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { APP, topic, sende, ueberblick, wien, lade, speichere, api, CHAT_ID, istAktiv } from "./zentrale.mjs";

const NACHHOLEN_MIN = 15; // verpasste Erinnerungen (z. B. Bot-Neustart) bis 15 min später noch schicken

function festeErinnerungen() {
  return JSON.parse(readFileSync(join(APP, "config/erinnerungen.json"), "utf8"));
}

// Ist eine feste Erinnerung heute fällig?
function heuteFaellig(e, { tag, wochentag }) {
  if (e.ab && tag < e.ab) return false;
  if (e.bis && tag > e.bis) return false;
  if (e.daten) return e.daten.includes(tag);
  if (e.tage) return e.tage.includes(wochentag);
  return false;
}

function minutenSeit(tag, hhmm, jetzt) {
  // beide Zeitpunkte als Wiener Ortszeit vergleichen (Minuten seit Mitternacht + Tag)
  const j = wien(jetzt);
  if (j.tag !== tag) return j.tag > tag ? Infinity : -Infinity;
  const [h1, m1] = hhmm.split(":").map(Number);
  const [h2, m2] = j.hhmm.split(":").map(Number);
  return h2 * 60 + m2 - (h1 * 60 + m1);
}

export function knoepfe(schluessel) {
  return {
    inline_keyboard: [[
      { text: "✅ Erledigt", callback_data: `e:ok:${schluessel}` },
      { text: "⏰ Später (1 h)", callback_data: `e:sp:${schluessel}` },
    ]],
  };
}

// Anhang für Angebote-Erinnerungen: was gerade auf der Merkliste steht (merkliste.json im Ordner des Topics „angebote“)
function merkliste() {
  try {
    const d = JSON.parse(readFileSync(join(topic("angebote").ordner, "merkliste.json"), "utf8"));
    const zeilen = (d.eintraege || []).map((e) => {
      const preis = e.bestaetigter_gesamtpreis_eur != null ? ` – ${e.bestaetigter_gesamtpreis_eur} €` : "";
      const deal = e.letzter_gemeldeter_deal?.frist ? ` (Deal bis ${e.letzter_gemeldeter_deal.frist.split("-").reverse().join(".")})` : "";
      return `• ${e.name}${preis}${deal}`;
    });
    return zeilen.length ? `\n\n📋 Auf der Merkliste (${zeilen.length}):\n${zeilen.join("\n")}` : "\n\n📋 Merkliste ist leer.";
  } catch {
    return "";
  }
}

async function schicke(schluessel, topicName, text, anhang = null) {
  const t = topic(topicName);
  const zusatz = anhang === "merkliste" ? merkliste() : "";
  const id = await sende(t, `⏰ ${text}${zusatz}`, { laut: true, extra: { reply_markup: knoepfe(schluessel) } });
  await ueberblick(topicName, "Erinnerung ausgelöst", { messageId: id });
}

// Wird alle 30 s vom Bot aufgerufen.
export async function pruefe(jetzt = new Date()) {
  const heute = wien(jetzt);
  const gesendet = lade("erinnerungen-gesendet.json", {});

  for (const e of festeErinnerungen()) {
    if (!heuteFaellig(e, heute)) continue;
    if (!istAktiv(e.topic)) continue; // Topic mit /deaktivieren ausgeschaltet
    const schluessel = `${e.id}@${heute.tag}`;
    if (gesendet[schluessel]) continue;
    const min = minutenSeit(heute.tag, e.zeit, jetzt);
    if (min < 0) continue;
    gesendet[schluessel] = new Date().toISOString();
    speichere("erinnerungen-gesendet.json", gesendet);
    if (min <= NACHHOLEN_MIN) await schicke(schluessel, e.topic, e.text, e.anhang);
  }

  // einmalige und verschobene Erinnerungen
  const offen = lade("erinnerungen-einmalig.json", []);
  const faellig = offen.filter((e) => new Date(e.wann) <= jetzt);
  if (faellig.length) {
    speichere("erinnerungen-einmalig.json", offen.filter((e) => new Date(e.wann) > jetzt));
    for (const e of faellig) await schicke(e.schluessel, e.topic, e.text, e.anhang);
  }

  // alte Einträge (älter als 14 Tage) aufräumen
  const grenze = Date.now() - 14 * 864e5;
  let geaendert = false;
  for (const [k, v] of Object.entries(gesendet)) {
    if (new Date(v).getTime() < grenze) { delete gesendet[k]; geaendert = true; }
  }
  if (geaendert) speichere("erinnerungen-gesendet.json", gesendet);
}

export function neueEinmalige({ topicName, wann, text, anhang = null }) {
  const offen = lade("erinnerungen-einmalig.json", []);
  const schluessel = `x${Date.now().toString(36)}`;
  offen.push({ schluessel, topic: topicName, wann: wann.toISOString(), text, anhang });
  speichere("erinnerungen-einmalig.json", offen);
  return schluessel;
}

export function offeneEinmalige() {
  return lade("erinnerungen-einmalig.json", []);
}

// Knopf gedrückt: ✅ oder ⏰
export async function knopf(cb, topicName) {
  const [, art, schluessel] = cb.data.split(":");
  const nachricht = cb.message;
  // Merkliste nicht in die Wiederholung übernehmen (wird beim erneuten Senden frisch angehängt)
  const text = (nachricht.text || "").split("\n\n— ")[0];
  const ohneListe = text.split("\n\n📋 ")[0];
  const { hhmm } = wien();
  if (art === "ok") {
    await api("editMessageText", {
      chat_id: CHAT_ID, message_id: nachricht.message_id,
      text: `${text}\n\n— ✅ erledigt um ${hhmm}`,
    });
    await ueberblick(topicName, "Erinnerung erledigt ✅", { messageId: nachricht.message_id });
    return "Erledigt ✅";
  }
  if (art === "sp") {
    const wann = new Date(Date.now() + 3600e3);
    neueEinmalige({ topicName, wann, text: ohneListe.replace(/^⏰ /, ""), anhang: ohneListe !== text ? "merkliste" : null });
    await api("editMessageText", {
      chat_id: CHAT_ID, message_id: nachricht.message_id,
      text: `${text}\n\n— ⏰ verschoben auf ${wien(wann).hhmm}`,
    });
    await ueberblick(topicName, `Erinnerung verschoben auf ${wien(wann).hhmm}`, { messageId: nachricht.message_id });
    return `Verschoben auf ${wien(wann).hhmm}`;
  }
  return "?";
}

// "/erinnere 17:00 Text" (heute, sonst morgen) oder "/erinnere 27.11. 17:00 Text"
export function parseErinnere(eingabe, jetzt = new Date()) {
  const m = eingabe.match(/^\s*(?:(\d{1,2})\.(\d{1,2})\.(\d{4})?\s+)?(\d{1,2})[:.](\d{2})\s+(.+)$/s);
  if (!m) return null;
  const [, tg, mo, jahr, h, mi, text] = m;
  const heute = wien(jetzt);
  let tag;
  if (tg) {
    const j = jahr || heute.tag.slice(0, 4);
    tag = `${j}-${mo.padStart(2, "0")}-${tg.padStart(2, "0")}`;
  } else {
    tag = heute.tag;
  }
  const hhmm = `${h.padStart(2, "0")}:${mi}`;
  let wann = wienNachDate(tag, hhmm);
  if (!tg && wann <= jetzt) wann = new Date(wann.getTime() + 864e5); // Uhrzeit schon vorbei → morgen
  if (tg && !jahr && wann <= jetzt) wann = wienNachDate(`${Number(heute.tag.slice(0, 4)) + 1}${tag.slice(4)}`, hhmm);
  return { wann, text: text.trim() };
}

// Wiener Ortszeit → Date (berücksichtigt Sommer-/Winterzeit)
function wienNachDate(tag, hhmm) {
  const probe = new Date(`${tag}T${hhmm}:00Z`);
  const versatz = new Date(probe.toLocaleString("en-US", { timeZone: "Europe/Vienna" })).getTime()
    - new Date(probe.toLocaleString("en-US", { timeZone: "UTC" })).getTime();
  return new Date(probe.getTime() - versatz);
}
