// Morgenübersicht in 🧭 Zentrale: Mo–Fr 08:00, Sa/So 11:00 (oder per Knopf „📋 Heute“).
// Inhalt: TickTick heute (nur lesen, über claude -p), Neues aus den Topics seit der letzten Übersicht,
// Erinnerungen des Tages.
import { spawn } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { APP, STATE, TOPICS, topic, sende, ueberblick, ortszeit, ZEITZONE, lade, speichere, istAktiv } from "./zentrale.mjs";
import { offeneEinmalige } from "./erinnerungen.mjs";

const CLAUDE = process.env.CLAUDE_BIN || "claude";
const T = "mcp__claude_ai_TickTick__";
const WERKZEUGE = ["list_projects", "get_project_with_undone_tasks", "list_undone_tasks_by_date",
  "list_undone_tasks_by_time_query", "filter_tasks", "get_task_by_id",
  "get_tool_details", "get_user_preference"].map((n) => T + n);
const KEIN_TICKTICK = "TICKTICK_FEHLT";
const VERSUCHE = 3;
const PAUSE_MS = 60 * 1000;

function uhrzeitFuer(wochentag) {
  return ["sa", "so"].includes(wochentag) ? "11:00" : "08:00";
}

function ereignisseSeit(isoZeit) {
  const pfad = join(STATE, "ereignisse.jsonl");
  if (!existsSync(pfad)) return [];
  const ab = isoZeit ? new Date(isoZeit) : new Date(Date.now() - 24 * 3600e3);
  return readFileSync(pfad, "utf8").split("\n").filter(Boolean)
    .map((z) => { try { return JSON.parse(z); } catch { return null; } })
    .filter((e) => e && new Date(e.zeit) > ab && e.quelle
      && !/^Antwort gesendet|^Freigabe|^Knopf nötig|^Erinnerung (verschoben|angelegt)/.test(e.ereignis));
}

function erinnerungenHeute(heute) {
  const fest = JSON.parse(readFileSync(join(APP, "config/erinnerungen.json"), "utf8"))
    .filter((e) => !(e.ab && heute.tag < e.ab) && !(e.bis && heute.tag > e.bis))
    .filter((e) => (e.daten ? e.daten.includes(heute.tag) : e.tage?.includes(heute.wochentag)))
    .filter((e) => istAktiv(e.topic))
    .map((e) => `${e.zeit} ${topic(e.topic).name}: ${e.text}`);
  const einmalig = offeneEinmalige()
    .filter((e) => ortszeit(new Date(e.wann)).tag === heute.tag)
    .map((e) => `${ortszeit(new Date(e.wann)).hhmm} ${topic(e.topic).name}: ${e.text}`);
  return [...fest, ...einmalig].sort();
}

function claudeKurz(prompt) {
  const env = { ...process.env, TZ: ZEITZONE };
  for (const k of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "CLAUDE_CODE_OAUTH_TOKEN"]) delete env[k];
  return new Promise((fertig) => {
    const kind = spawn(CLAUDE, ["-p", prompt, "--output-format", "json", "--model", "sonnet",
      "--permission-prompts", "none", "--allowedTools", WERKZEUGE.join(",")],
    { cwd: topic("zentrale").ordner, env, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    kind.stdout.on("data", (d) => (out += d));
    const timer = setTimeout(() => kind.kill("SIGTERM"), 5 * 60 * 1000);
    kind.on("close", () => {
      clearTimeout(timer);
      try { const j = JSON.parse(out); fertig(j.is_error ? null : j.result); } catch { fertig(null); }
    });
  });
}

export async function morgenuebersicht({ manuell = false } = {}) {
  const heute = ortszeit();
  const status = lade("bot-status.json", {});
  const neues = ereignisseSeit(status.uebersichtZeit);
  const erinnerungen = erinnerungenHeute(heute);

  const neuesText = neues.length
    ? neues.map((e) => `${ortszeit(new Date(e.zeit)).hhmm} ${topic(e.quelle).name}: ${e.ereignis}${e.fehler ? " (FEHLER)" : ""}`).join("\n")
    : "nichts";
  const prompt = `Erstelle die Tagesübersicht für ${heute.tag} (${heute.wochentag}), ${ZEITZONE}. Sie erscheint in Telegram.
1. Lies in TickTick (nur lesen!) die heute fälligen und überfälligen Aufgaben (alle Projekte). Gewohnheiten NICHT lesen und NICHT erwähnen.
   Die TickTick-Werkzeuge (mcp__claude_ai_TickTick__…) lädst du mit ToolSearch. Meldet ToolSearch „still connecting“, such bis zu 6-mal erneut.
   Bekommst du TickTick trotzdem nicht, gib NUR das Wort ${KEIN_TICKTICK} aus – keine Übersicht, nichts sonst.
2. Schreib die Übersicht auf Deutsch, kurz, ohne Markdown-Überschriften, ohne Tabellen, ohne **fett**. Genau dieser Aufbau, nichts weiter:
📋 Heute, <Wochentag> <TT.MM.>
✅ Aufgaben: (heute fällig, überfällige mit ⚠️; je Aufgabe eine Zeile mit Uhrzeit und Titel; russische Titel unverändert übernehmen; höchstens 10, Rest als „+ N weitere“)
⏰ Erinnerungen: (siehe unten, nur Uhrzeit + Topic + Kurztext; wenn keine: „keine“)
🆕 Seit der letzten Übersicht: (siehe unten, in einem Satz, Fehler zuerst; wenn nichts: „Ruhig.“)
Keine Gewohnheiten, kein „Wichtig heute“, kein Fazit. Nur die Übersicht ausgeben, nichts davor oder danach.

Erinnerungen heute:
${erinnerungen.join("\n") || "keine"}

Ereignisse seit der letzten Übersicht:
${neuesText}`;

  // Der TickTick-Konnektor verbindet sich beim Start von claude -p oft erst nach einigen Sekunden.
  // Dann neu versuchen (bis zu VERSUCHE-mal, mit Pause), statt „TickTick nicht erreichbar“ zu senden.
  let text = null;
  for (let versuch = 1; versuch <= VERSUCHE; versuch++) {
    const antwort = await claudeKurz(prompt);
    if (antwort && !antwort.includes(KEIN_TICKTICK)) { text = antwort; break; }
    if (versuch < VERSUCHE) await new Promise((r) => setTimeout(r, PAUSE_MS));
  }
  const t = topic("zentrale");
  const ersatz = `📋 Heute, ${heute.tag.split("-").reverse().join(".")}\n(TickTick konnte nicht gelesen werden)\n\n` +
    `⏰ Erinnerungen:\n${erinnerungen.join("\n") || "keine"}\n\n🆕 Seit der letzten Übersicht:\n${neuesText === "nichts" ? "Ruhig." : neuesText}`;
  const id = await sende(t, text || ersatz, { laut: !manuell });
  status.uebersichtZeit = new Date().toISOString();
  if (!manuell) status.uebersichtTag = heute.tag;
  speichere("bot-status.json", status);
  await ueberblick("zentrale", text ? "Morgenübersicht gesendet" : `Morgenübersicht ohne TickTick (${VERSUCHE} Versuche gescheitert)`, { messageId: id, fehler: !text });
}

// vom Takt jede halbe Minute aufgerufen
export async function pruefeUebersicht(jetzt = new Date()) {
  const w = ortszeit(jetzt);
  if (w.hhmm < uhrzeitFuer(w.wochentag)) return;
  const status = lade("bot-status.json", {});
  if (status.uebersichtTag === w.tag) return;
  // nur nachholen, wenn es nicht schon Nachmittag ist (z. B. Bot lag lange still)
  if (w.hhmm > "14:00") { status.uebersichtTag = w.tag; speichere("bot-status.json", status); return; }
  status.uebersichtTag = w.tag; // vorher setzen: nie doppelt
  speichere("bot-status.json", status);
  // nebenher laufen lassen: mit Wiederholungen kann es einige Minuten dauern, der Takt soll nicht warten
  morgenuebersicht().catch((e) => console.log(new Date().toISOString(), "Morgenübersicht", e.message));
}
