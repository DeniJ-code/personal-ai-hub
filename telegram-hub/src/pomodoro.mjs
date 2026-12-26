// Lern-Pomodoro über Telegram (Topic „lernen“).
//  - Erinnerung Mo–Fr 09:00, Sa/So 14:00: ✅ Erledigt · ⏰ Später (1 h) · ❌ Heute nicht
//  - ohne Antwort: einmal nachfragen Mo–Do 22:30, Fr–So 20:00
//  - jede Antwort wird gezählt (pomodoro.json)
import { api, CHAT_ID, topic, sende, ueberblick, ortszeit, lade, speichere } from "./zentrale.mjs";

const TEXT = "🍅 Zeit für 1 Pomodoro (25 min lernen).";
const NACHHOLEN_MIN = 120; // nach Bot-Neustart: Erinnerung bis 2 h später noch schicken
// Pause: bis einschließlich diesem Tag keine Erinnerung und keine Nachfrage (zählt nicht als verpasst).
export const PAUSE_BIS = ""; // z. B. "2026-12-24" in den Ferien

const erinnerungsZeit = (wt) => (["sa", "so"].includes(wt) ? "14:00" : "09:00");
const nachfrageZeit = (wt) => (["mo", "di", "mi", "do"].includes(wt) ? "22:30" : "20:00");

function minuten(hhmm) { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; }

function knoepfe(tag, mitSpaeter = true) {
  const reihe = [{ text: "✅ Erledigt", callback_data: `p:ok:${tag}` }];
  if (mitSpaeter) reihe.push({ text: "⏰ Später (1 h)", callback_data: `p:sp:${tag}` });
  reihe.push({ text: "❌ Heute nicht", callback_data: `p:nein:${tag}` });
  return { inline_keyboard: [reihe] };
}

async function schicke(tag, text, mitSpaeter = true) {
  const id = await sende(topic("lernen"), text, { laut: true, extra: { reply_markup: knoepfe(tag, mitSpaeter) } });
  return id;
}

// vom Bot-Takt alle 30 s aufgerufen
export async function pruefePomodoro(jetzt = new Date()) {
  const w = ortszeit(jetzt);
  if (w.tag <= PAUSE_BIS) return; // Pause: nichts schicken, nichts speichern
  const alle = lade("pomodoro.json", {});
  const heute = alle[w.tag] || {};
  const jetztMin = minuten(w.hhmm);
  let geaendert = false;

  // 1. Erinnerung zur gewohnten Zeit
  if (!heute.erinnert && jetztMin >= minuten(erinnerungsZeit(w.wochentag))) {
    heute.erinnert = new Date().toISOString();
    geaendert = true;
    if (jetztMin - minuten(erinnerungsZeit(w.wochentag)) <= NACHHOLEN_MIN && !heute.status) {
      heute.nachricht = await schicke(w.tag, TEXT);
      await ueberblick("lernen", "Pomodoro-Erinnerung", { messageId: heute.nachricht });
    }
  }
  // 2. „Später“: nach 1 h noch einmal
  if (heute.spaeter && !heute.status && new Date(heute.spaeter) <= jetzt) {
    delete heute.spaeter;
    geaendert = true;
    heute.nachricht = await schicke(w.tag, TEXT);
  }
  // 3. Abends einmal nachfragen, wenn noch keine Antwort
  if (!heute.status && !heute.nachgefragt && heute.erinnert && jetztMin >= minuten(nachfrageZeit(w.wochentag))) {
    heute.nachgefragt = true;
    geaendert = true;
    if (jetztMin < minuten("23:30")) {
      heute.nachricht = await schicke(w.tag, "🍅 Hast du heute ein Pomodoro geschafft?", false);
    }
  }
  if (geaendert) { alle[w.tag] = heute; speichere("pomodoro.json", alle); }
}

// Knopf gedrückt (p:ok|sp|nein:<tag>)
export async function pomodoroKnopf(cb) {
  const [, art, tag] = cb.data.split(":");
  const alle = lade("pomodoro.json", {});
  const eintrag = alle[tag] || {};
  const { hhmm } = ortszeit();
  const alt = (cb.message.text || TEXT).split("\n\n— ")[0];
  let vermerk, antwort;
  if (art === "ok") { eintrag.status = "ok"; vermerk = `✅ erledigt um ${hhmm}`; antwort = "Super ✅"; }
  else if (art === "nein") { eintrag.status = "nein"; vermerk = `❌ heute nicht`; antwort = "Notiert"; }
  else {
    eintrag.spaeter = new Date(Date.now() + 3600e3).toISOString();
    vermerk = `⏰ erinnere um ${ortszeit(new Date(eintrag.spaeter)).hhmm}`; antwort = "Ich erinnere dich in einer Stunde";
  }
  alle[tag] = eintrag;
  speichere("pomodoro.json", alle);
  await api("editMessageText", { chat_id: CHAT_ID, message_id: cb.message.message_id, text: `${alt}\n\n— ${vermerk}` }).catch(() => {});
  if (art !== "sp") await ueberblick("lernen", `Pomodoro ${art === "ok" ? "✅" : "❌"}`, { messageId: cb.message.message_id });
  return antwort;
}

// Wochenzahl für den Wochenrückblick (Selbststart, Platzhalter {POMODORO}):
// Woche Mo–So, die den Tag `tag` (JJJJ-MM-TT) enthält → "4/7 (Mo ✅, Di ❌, Mi –, …)"
export function pomodoroWoche(tag) {
  const alle = lade("pomodoro.json", {});
  const namen = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
  const d = new Date(`${tag}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); // Montag
  let ok = 0;
  const teile = namen.map((name, i) => {
    const t = new Date(d.getTime() + i * 864e5).toISOString().slice(0, 10);
    const s = alle[t]?.status;
    if (s === "ok") ok++;
    return `${name} ${s === "ok" ? "✅" : s === "nein" ? "❌" : "–"}`;
  });
  return `${ok}/7 (${teile.join(", ")})`;
}
