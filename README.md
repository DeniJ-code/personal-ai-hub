# Telegram Agent Hub

**One private Telegram group as the control center for several AI agents on a Linux server.**
Each forum topic is its own [Claude Code](https://claude.com/claude-code) agent that works in its own folder –
with approval buttons for anything risky, voice messages, reminders and scheduled runs.

*Deutsche Version weiter unten.* 🇩🇪

---

## Why I built it

I run several small AI projects on a VPS (job search, news digest, notes, a content studio for Instagram, learning).
Opening a terminal for each of them was too slow – especially on my phone. So I turned a Telegram group into
the user interface: every topic is one project, and I can talk to each agent like in a chat.

## What it does

| Feature | How it works |
|---|---|
| **One topic = one agent** | Each topic is mapped to a folder (`config/topics.json`). A message starts `claude -p` in that folder and the session is resumed, so the agent remembers the conversation. |
| **Router agent** | The 🧭 *Zentrale* topic does not do specialist work itself. It hands tasks to the right topic with a `WEITERGABE: <topic> \| <task>` line, which the bot forwards automatically. |
| **Human in the loop** | Risky tool calls (deleting, pushing, installing, writing outside the folder) go through a small **MCP permission server**. The bot shows ✅/❌ buttons in Telegram and waits for my answer (no answer in 15 min = no). |
| **Auto-approval for safe steps** | Read-only commands and edits inside the agent's own sandboxed folder run without a button (`src/auto-freigabe.mjs`), so I don't have to tap 15 times. |
| **Voice messages** | Voice notes are transcribed locally with `faster-whisper` (German + Russian, also mixed) and sent to the agent as text. |
| **Files & photos** | Files sent to a topic land in that topic's inbox and are passed to the agent. |
| **Reminders & scheduled runs** | Reminders with buttons (`config/erinnerungen.json`) and scheduled agent runs (`config/selbststarts.json`), e.g. a weekly news digest every Saturday. |
| **Daily overview** | Morning summary (tasks from TickTick, reminders, what happened since yesterday) and an evening report in a read-only 👁️ *Überblick* topic. |
| **Publishing with approval** | The content agent never publishes. It drops a job file; the bot sends a preview with ✅/❌, and only after ✅ it publishes via the Instagram Graph API through a temporary Cloudflare quick tunnel. |
| **Login watchdog** | The Claude login on the server expires after 30 days. Every day the bot checks `claude auth status` and warns 3 days in advance, so no agent silently stops working. |
| **Script notifications** | Cron jobs report into topics with `bin/tg-melden`. |

## Architecture

```mermaid
flowchart TB
    U["📱 Telegram group<br/>one topic per project"]
    BOT["⚙️ bot.mjs<br/>Node.js service"]
    W["🎙️ faster-whisper<br/>voice → text"]
    CRON["⏰ cron scripts"]

    subgraph AGENTS ["🤖 Claude Code agents – one folder each"]
        direction LR
        AZ["🧭 Zentrale<br/>router"]
        A1["💼 Jobs"]
        A2["📰 News"]
        A3["📓 Notes"]
    end

    MCP["🔐 MCP permission server"]

    U <-->|"long polling"| BOT
    BOT --- W
    CRON -->|"tg-melden"| BOT
    BOT -->|"claude -p"| AGENTS
    AGENTS -->|"risky step?"| MCP
    MCP -->|"✅ / ❌ buttons"| U
```

1. A message in a topic starts the agent of that topic.
2. The 🧭 Zentrale hands specialist tasks over to the right topic (`WEITERGABE`).
3. Before a risky step the agent asks the MCP permission server, which shows ✅/❌ buttons in Telegram.

No open port to the internet: the bot uses long polling, the permission server listens only on `127.0.0.1`.

## Tech stack

- **Node.js** (no framework, only `fetch`) – bot, scheduler, MCP server
- **Claude Code** CLI in headless mode (`claude -p`, session resume, `--permission-prompt-tool`)
- **MCP** (Model Context Protocol) – custom permission server over stdio
- **Python** – `faster-whisper` for speech-to-text, `Telethon` for clearing a topic's history
- **systemd** service, Linux sandbox (bubblewrap) per project folder
- Instagram **Graph API**, **Cloudflare** quick tunnel

## Project structure

```
bin/        bot.mjs (main loop), tg-melden (notify from scripts), auftrag (send a task from the terminal)
src/        claude-lauf.mjs (agent runs + approval), freigabe-mcp.mjs (MCP permission server),
            auto-freigabe.mjs, anmeldung.mjs, erinnerungen.mjs, selbststart.mjs, uebersicht.mjs, pomodoro.mjs, instagram-post.mjs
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

**Warum?** Ich betreibe mehrere kleine KI-Projekte auf einem VPS (Jobsuche, News, Notizen, Content für Instagram, Lernen).
Für jedes ein Terminal zu öffnen war zu umständlich, vor allem am Handy. Darum ist die Oberfläche jetzt Telegram.

**Was es kann:**
- Ein Topic = ein Agent, der im passenden Ordner arbeitet und sich an das Gespräch erinnert
- Die 🧭 Zentrale verteilt Aufgaben automatisch an das richtige Topic
- Riskante Schritte nur nach ✅ in Telegram (eigener MCP-Freigabe-Server), harmlose laufen automatisch
- Sprachnachrichten werden lokal mit Whisper in Text umgewandelt (Deutsch/Russisch)
- Erinnerungen mit Knöpfen, geplante Agenten-Läufe, Morgenübersicht und Tagesbilanz
- Instagram-Posts erst nach Vorschau und ✅ veröffentlichen
- Anmelde-Wächter: warnt 3 Tage bevor die 30-Tage-Anmeldung von Claude abläuft
- Skripte melden sich mit `bin/tg-melden` im passenden Topic

**Was ich dabei gelernt habe:** Agenten über die Claude-Code-CLI steuern, ein eigenes MCP-Werkzeug bauen,
Human-in-the-Loop-Freigaben, Linux-Dienste (systemd) und Sandboxing, Arbeiten mit APIs (Telegram, Instagram Graph API),
lokale Spracherkennung.

## License

MIT
