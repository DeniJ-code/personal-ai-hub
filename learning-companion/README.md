# Learning Companion

*Part of [personal-ai-hub](../README.md).*

Self-hosted, gamified learning companion for a personal study path. Chapters, XP and ranks, a skill tree where unused skills get rusty, daily streaks with freezes, review questions and a tempo indicator keep you on track. An AI tutor (Claude Code CLI) answers questions about the current lesson. UI and tutor language are Russian (strings live in `public/` and `src/assistent/prompt.mjs`); code and comments are German.

## Features

- **Learning path**: chapters with lessons, boss tasks and links, loaded from a JSON file (`beispiel/lernpfad.example.json`).
- **Game layer**: XP, ranks, skill tree with rust (skills decay when not practised), streak with freeze days, trophies page.
- **Review questions** and a **tempo indicator** (hours left vs. target date).
- **AI tutor** via the `claude -p` CLI with read-only, path-scoped tools (own chat folder and an optional notes folder; database and config are blocked) and a "mixed" tutoring mode (explain, then ask a check question).
- **Voice input**: a persistent local `faster-whisper` worker (`sprache/worker.py`), audio is transcribed in chunks while recording.
- **Sandbox exercises**: rootless Docker containers (no network, read-only, time-limited), terminal in the browser with xterm.js over WebSocket; a small catalog of git/linux tasks with `setup.sh`/`check.sh`.
- **Chapter summaries** are exported as Markdown to an Obsidian-style inbox folder.
- **Access only via Tailscale**: the server binds to localhost, host check locally, `Tailscale-User-Login` check behind `tailscale serve`.
- **Installable app (PWA)**: web manifest, icons and a network-first service worker (pages, styles, scripts and fonts stay available on a weak connection; API and terminal are never cached). Responsive layout with a light and a dark theme.

## Architecture

```
public/            static UI (HTML, ES modules, CSS): start, assistant chat, sandbox, trophies
src/server.mjs     HTTP server, host/login protection, static files
src/api/           status, rewards, chats (SSE), files + voice, settings, sandbox
src/spiel/         game logic: xp, streak, tempo, rust, progress
src/assistent/     claude CLI call, prompt, result parsing
src/sandbox/       docker wrapper, terminal (WebSocket), task catalog
src/db.mjs         SQLite (node:sqlite) storage
src/lernpfad.mjs   learning path loading/validation
sprache/worker.py  faster-whisper worker
deploy/            systemd unit + install guide
```

Node.js only, no build step. Dependencies: `ws`, `@xterm/xterm`, `mermaid`, fonts; `node-pty` optional.

## Setup

1. `npm install` (Node.js 22+; needs the built-in `node:sqlite`).
2. `cp config/config.example.json config/config.json` and adjust paths (Claude CLI, notes folders, Whisper venv/model, target dates) and `zeitzone` (IANA time zone for days, streaks and the day/night theme; default `UTC`).
3. `mkdir daten && cp beispiel/lernpfad.example.json daten/lernpfad.json`, then edit your own path.
4. `npm start` (default `http://127.0.0.1:8740`).
5. Optional: sandbox (rootless Docker, image from `sandbox/image`), systemd service and Tailscale: see `deploy/INSTALL.md`.

`daten/` (database, learning path, uploads) and `config/config.json` are private and git-ignored.

## Tests

```
npm test    # node --test; Docker/WebSocket tests are skipped without Docker
```

## License

MIT, see `LICENSE`.

---

## Deutsch (kurz)

Selbst gehostete, spielerische Lern-Begleiter-App: Kapitel, XP, Ränge, Skill-Baum mit Rost, Serie mit Freeze-Tagen, Wiederholungsfragen und Tempo-Anzeige. KI-Tutor über die Claude-Code-CLI (nur Lesen, pfadgebunden, Modus „gemischt“), Spracheingabe mit lokalem faster-whisper-Worker, Übungen in rootless Docker mit xterm.js-Terminal, Kapitel-Zusammenfassungen in einen Obsidian-Eingang, Zugriff nur über Tailscale. Als App installierbar (PWA), helles und dunkles Theme, fürs Handy angepasst.

Start: `npm install`, Config aus `config/config.example.json` kopieren, Lernpfad aus `beispiel/lernpfad.example.json` nach `daten/lernpfad.json`, `npm start`. Tests: `npm test`.
