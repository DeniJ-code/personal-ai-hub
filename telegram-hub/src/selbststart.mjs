// Selbststart: Ein Topic-Agent beginnt zu festen Zeiten von sich aus ein Gespräch
// (z. B. Wochenrückblick So 20:00). Der Besitzer antwortet einfach im Topic.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { APP, STATE, topic, ueberblick, ortszeit, lade, speichere, istAktiv } from "./zentrale.mjs";
import { tagebuchPfad } from "./dirigent.mjs";
import { auftrag } from "./claude-lauf.mjs";
import { pomodoroWoche } from "./pomodoro.mjs";

const NACHHOLEN_MIN = 60; // nach Bot-Neustart höchstens 1 h später noch starten

// ISO-Kalenderwoche der aktuellen Woche "2026-KW47"
function kalenderwoche(tag) {
  const d = new Date(`${tag}T12:00:00Z`);
  const wt = (d.getUTCDay() + 6) % 7; // Mo = 0
  d.setUTCDate(d.getUTCDate() - wt + 3); // Donnerstag dieser Woche
  const jahr = d.getUTCFullYear();
  const erster = new Date(Date.UTC(jahr, 0, 4));
  const kw = 1 + Math.round(((d - erster) / 864e5 - 3 + ((erster.getUTCDay() + 6) % 7)) / 7);
  return `${jahr}-KW${String(kw).padStart(2, "0")}`;
}

export async function pruefeSelbststarts(jetzt = new Date()) {
  const w = ortszeit(jetzt);
  const liste = JSON.parse(readFileSync(join(APP, "config/selbststarts.json"), "utf8"));
  const erledigt = lade("selbststarts.json", {});
  for (const s of liste) {
    if (s.pause) continue; // "pause": true → vorübergehend aus
    if (s.ab && w.tag < s.ab) continue;
    if (s.bis && w.tag > s.bis) continue;
    if (!(s.tage || []).includes(w.wochentag)) continue;
    const schluessel = `${s.id}@${w.tag}`;
    if (erledigt[schluessel]) continue;
    const [h, m] = s.zeit.split(":").map(Number);
    const [jh, jm] = w.hhmm.split(":").map(Number);
    const diff = jh * 60 + jm - (h * 60 + m);
    if (diff < 0) continue;
    erledigt[schluessel] = new Date().toISOString();
    speichere("selbststarts.json", erledigt);
    if (diff > NACHHOLEN_MIN) continue;
    if (!istAktiv(s.topic)) continue; // Topic mit /deaktivieren ausgeschaltet
    const t = topic(s.topic);
    await ueberblick(s.topic, "Selbststart (Agent beginnt das Gespräch)");
    await auftrag(t, s.prompt.replaceAll("{KW}", kalenderwoche(w.tag)).replaceAll("{POMODORO}", pomodoroWoche(w.tag))
      .replaceAll("{TAGEBUCH}", tagebuchPfad(STATE, w.tag)), null, { stumm: !!s.stumm });
  }
}

export { kalenderwoche };
