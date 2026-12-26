# Gym Tracker

*Part of [personal-ai-hub](../README.md).*

A small, fast workout log I built to replace a bloated fitness app. Phone-first, installable as an app (PWA),
works with bad reception in the gym, private behind Tailscale. UI is German, code comments are German.

![Training day, exercise with rest timer, history entry](docs/screens.png)

## Features

- **Plan**: 4 training days, editable in the app (exercises, sets, reps per set like `12.10.8.6` or ranges like `12/15`, rest, video link, notes).
- **Logging**: one row per set (kg + reps), pre-filled with the values from last time; ✓ marks a set done and shows `+2,5 kg` / `+1 Wdh.` against last time.
- **Rest stopwatch**: counts up after each set (no alarm), "next set" stores the real rest time per set.
- **Skip**: skip a whole exercise or the remaining sets (e.g. 3 of 4), undoable, kept in the history.
- **Progress**: chart of the heaviest weight per session for every exercise, summary after the workout (duration, sets, volume, change vs. last time).
- **History** with a detail page per workout (delete needs a second tap).
- **Exercise videos**: public YouTube videos embedded via `youtube-nocookie.com`, loaded only after a tap.

## How it works

- **Offline first**: the browser keeps the whole state in `localStorage` and works without a connection; changes are sent
  in the background (debounced `PUT`, retried every 15 s, pulled again every 30 s and when the app comes back to the foreground).
- **Merge instead of overwrite** (`public/shared.js`, shared by server and browser): plan per training day = newer change wins,
  history = union by id with tombstones for deleted workouts, running session = newer wins, a finished session is never brought back.
  So phone and PC can both be used, even offline, without losing a workout.
- **Server**: Node.js `http` only, no dependencies, no build step. State is one JSON file, written atomically (temp file + rename, `.bak` copy).
  A state file that cannot be read (broken JSON or not a valid state) is never replaced silently: it is moved to
  `state.defekt-<timestamp>.json` next to it, together with a copy of the last `.bak`, one line is logged, and the app starts
  with the empty plan. Later writes never touch these copies.
- **Security**: binds to `127.0.0.1`, published only inside the tailnet with `tailscale serve`; the `Tailscale-User-Login`
  header must match the configured login; strict CSP (only the YouTube embed is allowed as a frame).
- **PWA**: manifest, icons, network-first service worker (the app shell stays available offline, the API is never cached).
- **Tests**: `npm test` (merge rules, tombstones, storage, server, access check).

```
public/        UI (app.js, style.css), shared.js (merge rules), seed.js (demo plan + video links), sw.js
src/           server.mjs (HTTP, access check, static files), store.mjs (JSON storage)
deploy/        systemd unit + install guide
```

## Setup

1. Node.js 22+. `cp config/config.example.json config/config.json`
2. `npm start` → http://127.0.0.1:8741
3. On a server: see [`deploy/INSTALL.md`](deploy/INSTALL.md) (systemd + `tailscale serve` + login lock).

Edit `public/seed.js` for your own starting plan, or just change it in the app.

---

🇩🇪 **Kurz auf Deutsch:** Kleines Trainings-Tagebuch statt einer überladenen Fitness-App: Plan bearbeiten, Sätze mit Gewicht und
Wiederholungen (vorausgefüllt vom letzten Mal), Pausen-Stoppuhr, Übung/Sätze auslassen, Fortschrittsdiagramm, Verlauf, Videos.
Offline-fähig mit Abgleich (Plan pro Tag: jüngere Änderung gewinnt, Verlauf: Vereinigung), ohne Abhängigkeiten, nur über Tailscale erreichbar.
