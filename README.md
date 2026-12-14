# personal-ai-hub

**My self-hosted AI assistants on one small Linux server.**
Everything runs on a VPS, uses the [Claude Code](https://claude.com/claude-code) CLI as the agent engine and is reachable only by me
(Telegram bot for my own account, web app only inside my Tailscale network).

*Deutsche Version weiter unten.* 🇩🇪

| Project | What it is | Stack |
|---|---|---|
| [**telegram-hub**](telegram-hub/) | One private Telegram group as the control center: every forum topic is its own agent working in its own folder, and one conductor agent coordinates them all (hands work on, gets results back, keeps a shared situation file). ✅/❌ approval buttons for risky steps, voice messages, reminders and scheduled runs. | Node.js, Telegram Bot API, own MCP permission server, faster-whisper, systemd |
| [**learning-companion**](learning-companion/) | A gamified learning web app for my own study path: XP, ranks, streaks, skills that get rusty, an AI tutor that only reads my study notes, voice input and terminal exercises in rootless Docker. | Node.js (no framework, `node:sqlite`), vanilla JS, SSE, xterm.js + WebSocket, rootless Docker, Tailscale |
| [**lead-radar**](lead-radar/) | A daily radar for small freelance jobs: reads public request listings, Claude rates fit and drafts a reply, each match lands in a Telegram topic with status buttons. Never sends anything itself. | Node.js (no dependencies), `claude -p` with JSON output, cron, Telegram buttons via telegram-hub |

## Why

I am learning backend and AI engineering. Instead of toy examples, I build the tools I use every day and keep them small,
readable and safe: agents only get the rights they need, risky actions need my approval, private data never leaves the server.

## Shared ideas

- **Claude Code CLI as the engine** (`claude -p`, resumed sessions, tool and path allow/deny lists) instead of a hand-written agent loop.
- **Human in the loop**: nothing risky runs without a button press.
- **Local speech recognition** with `faster-whisper` (German and Russian, also mixed).
- **No open ports**: Telegram long polling, the web app binds to localhost behind `tailscale serve`.
- **Code comments are German**, READMEs are English with a short German part. All three projects are cleaned copies of my real daily tools.

Each folder has its own README with setup steps.

## License

MIT, see `LICENSE`.

---

## 🇩🇪 Deutsch

**Meine selbst gehosteten KI-Assistenten auf einem kleinen Linux-Server.** Alles läuft auf einem VPS, als Agenten-Motor dient die
Claude-Code-CLI, Zugriff habe nur ich (Telegram-Bot nur für mein Konto, Web-App nur in meinem Tailscale-Netz).

- **telegram-hub**: eine private Telegram-Gruppe als Steuerzentrale; jedes Topic ist ein eigener Agent mit eigenem Ordner,
  ein Dirigent-Agent koordiniert alle (verteilt Arbeit, bekommt Ergebnisse zurück, pflegt ein gemeinsames Lagebild),
  Freigabe-Knöpfe für alles Riskante, Sprachnachrichten, Erinnerungen, geplante Läufe.
- **learning-companion**: spielerische Lern-Web-App für meinen eigenen Lernpfad: XP, Ränge, Serien, Skills mit Rost,
  KI-Tutor, der nur meine Lernnotizen liest, Spracheingabe und Terminal-Übungen in rootless Docker.
- **lead-radar**: täglicher Radar für kleine Freelance-Aufträge (öffentliche Anfragen, Claude bewertet und schreibt
  einen Antwort-Entwurf, Treffer mit Status-Knöpfen in Telegram). Sendet nie selbst.

Warum? Ich lerne Backend und AI Engineering und baue dafür Werkzeuge, die ich wirklich jeden Tag benutze: klein, lesbar und sicher.
