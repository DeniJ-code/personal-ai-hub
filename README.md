# personal-ai-hub

**The apps and AI agents I actually use every day, self-hosted on one small Linux server.**

Not demos: each project replaced a tool I was using before, runs 24/7 on a VPS and is private by design
(no open ports, web apps only inside my Tailscale network, the Telegram bot only answers my account).
I use them to learn backend and AI engineering on real problems: real users (me), real data, real failures.

*Deutsche Version weiter unten.* 🇩🇪

| Project | What it is | Stack |
|---|---|---|
| [**learning-companion**](learning-companion/) | My study app: a learning path with XP, ranks, streaks and skills that get rusty, an AI tutor that only reads my own study notes, voice input, and Linux/git exercises in a browser terminal backed by rootless Docker. | Node.js (`node:sqlite`, no framework), vanilla JS, SSE, WebSocket + xterm.js, rootless Docker, faster-whisper, PWA |
| [**gym-tracker**](gym-tracker/) | My workout log, built to replace a bloated fitness app: sets pre-filled from last time, rest stopwatch, skip sets, progress charts, history. Works offline in the gym and syncs phone and PC without losing data. | Node.js (zero dependencies), offline-first sync with merge rules, PWA |
| [**telegram-hub**](telegram-hub/) | One private Telegram group as the control center for my agents: every forum topic is a Claude Code agent with its own folder and rights, a conductor agent hands work between them; risky steps need my ✅. | Node.js, Telegram Bot API, Claude Code CLI, own MCP permission server, faster-whisper, systemd |

## Engineering highlights

- **Offline first, no lost data**: the gym tracker keeps its state in the browser and syncs in the background. Server and browser share one
  merge module (newer plan change wins per day, history is a union with tombstones, a finished workout is never revived), covered by tests.
- **Security as a default, not an add-on**: services bind to `localhost`, are published only with `tailscale serve`, and check the
  `Tailscale-User-Login` header against one allowed login. Agents get path-scoped allow/deny lists; anything risky (money, deleting,
  pushing, installing) waits for a button press. Exercise containers run rootless, without network, read-only and time-limited.
- **AI with clear limits**: the Claude Code CLI is the engine (`claude -p`, resumed sessions) instead of a hand-written agent loop.
  The tutor is read-only on my notes, the conductor only delegates writing work to the agent that owns the folder.
- **Small and boring on purpose**: no frameworks, no build step, few dependencies, atomic file writes, `node --test`
  (≈160 tests across the projects), systemd units and install guides for every app.
- **Installable**: both web apps are PWAs (manifest, icons, network-first service worker) and are designed phone-first.

## Why

I am learning backend and AI engineering. Instead of toy examples I build the tools I need and keep them small, readable and safe.
Everything here is a cleaned copy of the code that runs on my server; private data, real names and my real plans are removed.

**Code comments are German**, READMEs are English with a short German part. Each folder has its own README with setup steps.

## License

MIT, see `LICENSE`.

---

## 🇩🇪 Deutsch

**Die Apps und KI-Agenten, die ich wirklich jeden Tag benutze, selbst gehostet auf einem kleinen Linux-Server.**
Keine Demos: Jedes Projekt hat ein Werkzeug ersetzt, das ich vorher benutzt habe, läuft rund um die Uhr auf einem VPS und ist privat
(keine offenen Ports, Web-Apps nur in meinem Tailscale-Netz, der Telegram-Bot antwortet nur meinem Konto).

- **learning-companion**: meine Lern-App mit Lernpfad, XP, Rängen, Serien und Skills, die „rosten“, KI-Tutor, der nur meine eigenen
  Lernnotizen liest, Spracheingabe und Linux/Git-Übungen im Browser-Terminal (rootless Docker).
- **gym-tracker**: mein Trainings-Tagebuch statt einer überladenen Fitness-App: Sätze vom letzten Mal vorausgefüllt, Pausen-Stoppuhr,
  Sätze auslassen, Fortschritt, Verlauf. Funktioniert offline im Studio und gleicht Handy und PC ohne Datenverlust ab.
- **telegram-hub**: eine private Telegram-Gruppe als Steuerzentrale meiner Agenten: jedes Topic ist ein Claude-Code-Agent mit eigenem
  Ordner und eigenen Rechten, ein Dirigent verteilt die Arbeit, Riskantes braucht mein ✅.

Warum? Ich lerne Backend und AI Engineering und baue dafür Werkzeuge, die ich wirklich brauche: klein, lesbar und sicher.
