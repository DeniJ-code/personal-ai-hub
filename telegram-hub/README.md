# Telegram Agent Hub

*Part of [personal-ai-hub](../README.md).*

**One private Telegram group as the control center for several AI agents on a Linux server.**
Each forum topic is its own [Claude Code](https://claude.com/claude-code) agent that works in its own folder –
with approval buttons for anything risky, voice messages, reminders and scheduled runs.

*Deutsche Version weiter unten.* 🇩🇪

---

## Why I built it

I run several small AI projects on a VPS (deal finder, notes, learning).
Opening a terminal for each of them was too slow – especially on my phone. So I turned a Telegram group into
the user interface: every topic is one project, and I can talk to each agent like in a chat.

## In action

<p>
  <img src="docs/approval.png" alt="Approval buttons before a file is deleted" width="49%">
  <img src="docs/voice.png" alt="Voice note transcribed and answered" width="49%">
</p>

## What it does

| Feature | How it works |
|---|---|
| **One topic = one agent** | Each topic is mapped to a folder (`config/topics.json`). A message starts `claude -p` in that folder and the session is resumed, so the agent remembers the conversation. |
| **Conductor agent** | The 🧭 *Zentrale* topic is one brain for all topics (`src/dirigent.mjs`). It reads every topic's folder itself and hands anything that writes to the right topic with a `WEITERGABE: <topic> \| <task>` line. When the topics are done, their results come **back** to the Zentrale automatically (parallel tasks are collected, max. 3 rounds, partial results after 20 min), so it can summarise or take the next step. |
| **Shared situation file** | The Zentrale keeps a short `lage/LAGE.md` (priorities, dates, decisions). It is added to every topic's instructions, so all agents share the same picture. A scheduled evening round updates it from a 14-day diary of all conversations and sends memory-maintenance tasks to topics. The round runs in silent mode: it only writes to me when I have to decide or know something. |
| **Human in the loop** | Risky tool calls (deleting, pushing, installing, writing outside the folder) go through a small **MCP permission server**. The bot shows ✅/❌ buttons in Telegram and waits for my answer (no answer in 15 min = no). While an approval is waiting, the agent's own 15-minute run limit is paused. |
| **Auto-approval for safe steps** | Read-only commands and edits inside the agent's own sandboxed folder run without a button (`src/auto-freigabe.mjs`), so I don't have to tap 15 times. Agents may also keep their own memory (`CLAUDE.md`, `AGENTS.md`, Claude memory) up to date without a button; security settings (`.claude/settings.json`) and secrets always need ✅. Tests: `npm test`. |
| **Pinned scripts** | A topic's own, reviewed Python script can run without a button (`"skripte"` in `config/topics.json`): only while its SHA-256 matches the pinned one, only with the listed subcommands, and only if no file next to it could shadow a standard module. After a reviewed change: `bin/skript-freigeben.mjs <topic> <path>`. Any other Python code still needs ✅. |
| **Security checks** | The approval button always shows the full command or file content (very long text: start + end with a warning). Indirect execution (shells, interpreters, `-exec`, `git -c`, sed `e`), writing flags of "read-only" tools (`sort -o`, `xxd -r`, …), globs and recursive searches that reach `.env`/keys, and `cd` into protected folders all need ✅. `.env`, keys and credentials are always blocked for Read (`--disallowedTools`). Forwarded messages, voice notes and file captions are marked as foreign text, not instructions. Tests: `test/sicherheit.test.mjs`. |
| **Voice messages** | Voice notes are transcribed locally with `faster-whisper` (German + Russian, also mixed) and sent to the agent as text. |
| **Files & photos** | Files sent to a topic land in that topic's inbox and are passed to the agent. |
| **Reminders & scheduled runs** | Reminders with buttons (`config/erinnerungen.json`) and scheduled agent runs (`config/selbststarts.json`), e.g. a weekly review every Sunday. |
| **Daily overview** | Morning summary (tasks from TickTick, reminders, what happened since yesterday; retried in the background if the TickTick connector is still connecting) and an evening report in a read-only 👁️ *Überblick* topic. |
| **Login watchdog** | The Claude login on the server expires after 30 days. Every day the bot checks `claude auth status` and warns 3 days in advance, so no agent silently stops working. |
| **Model per topic** | `/modell` shows buttons: Sonnet or Opus, effort *mittel* or *hoch* (`claude --effort`). Default Sonnet · mittel, reset every night. |
| **Switch topics off** | `/deaktivieren` pauses a topic (no chat, no scheduled runs, no fixed reminders), `/aktivieren` turns it back on. Cron scripts check it with `bin/topic-aktiv <topic> \|\| exit 0`. |
| **Lead status buttons** | A script can post items (e.g. freelance leads) with buttons (✉️ replied · 💬 got an answer · ✅ order · ❌ not a fit). The bot handles `ld:` callbacks in `src/lead-knopf.mjs`, saves the status and marks the chosen button. |
| **Script notifications** | Cron jobs report into topics with `bin/tg-melden`. |
| **Tasks from the terminal** | `bin/auftrag <topic> "…"` hands a task to a topic agent. With `--lesen <folder>` the agent may additionally read that folder for this one task (e.g. source material), its permanent rights stay the same. With `--warten` the script waits for the agent's result and prints it. |

## Architecture

![How Telegram Agent Hub works](docs/architecture.svg)

### What happens when you send a message

| Step | Where | What happens |
|---|---|---|
| **1. You write** | 📱 Telegram topic | You send text, a voice note or a file into a topic, e.g. *🏷️ Deals*. |
| **2. The bot receives it** | ⚙️ `bin/bot.mjs` | The bot picks it up via long polling (no open port). Voice notes are turned into text locally with faster-whisper. |
| **3. The right agent starts** | 🤖 `src/claude-lauf.mjs` | The topic decides the folder. The bot runs `claude -p` there and resumes the topic's session, so the agent remembers the conversation. |
| **4. Zentrale conducts** | 🧭 conductor agent | The *Zentrale* answers read-only questions across all topics itself. Work that changes something goes to the right topic with `WEITERGABE: deals \| …`; the bot passes it on and brings the result back to the Zentrale, which sums it up. |
| **5. You approve risky steps** | 🔐 `src/freigabe-mcp.mjs` | Before deleting, pushing or installing, the agent asks the MCP approval server. You get **Allow / Deny** buttons in Telegram. Safe steps (reading, editing inside its own folder) run automatically. |
| **6. The answer comes back** | 📱 same topic | Short and phone-friendly. A one-line log entry goes to the read-only *Overview* topic. |

### Running in the background

| Part | File | Job |
|---|---|---|
| ⏰ Scheduler | `src/erinnerungen.mjs`, `src/selbststart.mjs` | Reminders with buttons, scheduled agent runs (e.g. a weekly review) |
| 📋 Daily overview | `src/uebersicht.mjs` | Morning summary and evening report |
| 🔑 Login watchdog | `src/anmeldung.mjs` | Warns 3 days before the Claude login expires |
| 📣 Notifications | `bin/tg-melden` | Cron jobs post their results into the right topic |

## Tech stack

- **Node.js** (no framework, only `fetch`) – bot, scheduler, MCP server
- **Claude Code** CLI in headless mode (`claude -p`, session resume, `--permission-prompt-tool`)
- **MCP** (Model Context Protocol) – custom permission server over stdio
- **Python** – `faster-whisper` for speech-to-text, `Telethon` for clearing a topic's history
- **systemd** service, Linux sandbox (bubblewrap) per project folder

## Project structure

```
bin/        bot.mjs (main loop), tg-melden (notify from scripts), auftrag (send a task from the terminal)
src/        claude-lauf.mjs (agent runs + approval), freigabe-mcp.mjs (MCP permission server),
            dirigent.mjs (return channel, situation file, diary), auto-freigabe.mjs, anmeldung.mjs, erinnerungen.mjs, selbststart.mjs, uebersicht.mjs, pomodoro.mjs, lead-knopf.mjs
test/       npm test (conductor logic, auto-approval rules, security checks)
sprache/    transkribiere.py (voice → text)
konto/      Telethon scripts for /clear
config/     *.example.json – copy to *.json and adapt
deploy/     systemd unit, sudoers rule for restarting
```

## Setup (short)

1. Create a bot with @BotFather, create a private group with **topics**, add the bot as admin.
2. `cp .env.example .env` and fill in token, group id and your own user id.
3. `cp config/topics.example.json config/topics.json` (and the other examples), adapt folders.
4. Install and log in to Claude Code (`claude`), then start: `node bin/bot.mjs` – missing topics are created automatically.
5. Optional: run it as a service with `deploy/telegram-zentrale.service`.

> Code comments and agent prompts are in German – this is my real daily tool, cleaned of private data.

---

## 🇩🇪 Deutsch

**Eine private Telegram-Gruppe als Steuerzentrale für mehrere KI-Agenten auf einem Linux-Server.**
Jedes Topic ist ein eigener Claude-Code-Agent mit eigenem Ordner – mit Freigabe-Knöpfen für alles Riskante,
Sprachnachrichten, Erinnerungen und Zeitplänen.

**Warum?** Ich betreibe mehrere kleine KI-Projekte auf einem VPS (Angebotssuche, Notizen, Lernen).
Für jedes ein Terminal zu öffnen war zu umständlich, vor allem am Handy. Darum ist die Oberfläche jetzt Telegram.

**Was es kann:**
- Ein Topic = ein Agent, der im passenden Ordner arbeitet und sich an das Gespräch erinnert
- Die 🧭 Zentrale ist der Dirigent: liest alle Ordner selbst, verteilt Schreibendes an das richtige Topic und bekommt die Ergebnisse automatisch zurück
- Gemeinsames Lagebild (`lage/LAGE.md`) für alle Topics, Abendrunde pflegt es und das Gedächtnis der Topics
- Riskante Schritte nur nach ✅ in Telegram (eigener MCP-Freigabe-Server), harmlose laufen automatisch
- Sprachnachrichten werden lokal mit Whisper in Text umgewandelt (Deutsch/Russisch)
- Aufträge aus dem Terminal (`bin/auftrag`), auf Wunsch mit zusätzlichem Leseordner nur für diesen Auftrag (`--lesen`)
- Erinnerungen mit Knöpfen, geplante Agenten-Läufe, Morgenübersicht und Tagesbilanz
- Anmelde-Wächter: warnt 3 Tage bevor die 30-Tage-Anmeldung von Claude abläuft
- Topics mit `/deaktivieren` pausieren (auch Selbststarts und feste Erinnerungen) und mit `/aktivieren` wieder einschalten (Skripte prüfen das mit `bin/topic-aktiv`)
- Status-Knöpfe für Einträge, die ein Skript postet, z. B. Freelance-Anfragen (`src/lead-knopf.mjs`)
- Skripte melden sich mit `bin/tg-melden` im passenden Topic

**Was ich dabei gelernt habe:** Agenten über die Claude-Code-CLI steuern, ein eigenes MCP-Werkzeug bauen,
Human-in-the-Loop-Freigaben, Linux-Dienste (systemd) und Sandboxing, Arbeiten mit APIs (Telegram),
lokale Spracherkennung.

## License

MIT
