# Lead Radar

*Part of [personal-ai-hub](../README.md).*

**A daily radar for small freelance jobs (simple websites, online booking).** Every morning it reads public request
listings on two job boards, lets Claude judge which requests fit, and posts each new match into a Telegram topic
with a short reason, a price hint and a ready-to-send reply draft. Buttons track what happened to each lead.

*Deutsche Version weiter unten.* 🇩🇪

## Why

I want my first small paying clients. In Austria, unsolicited advertising e-mails and calls to companies need prior
consent (§ 174 TKG 2021), so cold outreach is off the table. The radar only looks for people who **ask for help
themselves**, and it never sends anything: it suggests, I decide and reply.

## How it works

```
cron 09:00 → bin/radar.sh (skips if the topic is switched off)
  → fetch listing pages (own User-Agent, 2 s pause, no login)
  → parsers per source (src/quellen/*.mjs) → known/closed/older than 21 days filtered (src/bekannt.mjs)
  → sort: core districts → wider area → rest of Vienna → Austria/remote → rest; tiny budgets last (src/rang.mjs)
  → claude -p (no tools, --safe-mode) rates max. 15 candidates, returns JSON (src/bewertung.mjs, prompts/bewertung.md)
  → one Telegram message per match with status buttons (src/nachricht.mjs, via ../telegram-hub)
  → remembered only after the message was sent (daten/bekannt.json)
```

- Status buttons (`ld:<status>:<id>`) are handled by the Telegram hub (`../telegram-hub/src/lead-knopf.mjs`), which writes
  `daten/status.json`. Each data file has exactly one writer.
- If Claude fails or hits a limit, nothing is marked as known and the candidates come back the next day.
- If a source changes its layout (0 entries), the run warns in the overview topic and the other sources continue.
- An exclusion list of industries I do not serve lives in the prompt.

## Setup

1. Node.js 22+, Claude Code CLI logged in, the Telegram hub from `../telegram-hub` running with a `leads` topic
   (see `config/topics.example.json` there).
2. Sources: `config/quellen.json`.
3. Test run: `bin/radar.sh`, then cron: `0 9 * * * /path/to/lead-radar/bin/radar.sh`.

`daten/` (known leads, statuses, logs) is private and git-ignored.

## Tests

```
npm test          # unit tests, no network
npm run test:alle # also parser tests; run bin/fixtures-holen.sh first (real pages, not in the repo)
```

---

## 🇩🇪 Deutsch (kurz)

Täglicher Radar für kleine Freelance-Aufträge (Visitenkarten-Website, Online-Terminbuchung): liest öffentliche
Anfragen auf zwei Auftragsbörsen, Claude prüft Passung, Ausschlüsse und schreibt einen deutschen Antwort-Entwurf,
jeder neue Treffer kommt mit Status-Knöpfen ins Telegram-Topic. Kein Kaltakquise-Werkzeug: Werbe-E-Mails an Firmen
brauchen in Österreich eine Einwilligung (§ 174 TKG), deshalb nur Antworten auf Anfragen, und gesendet wird nur von Hand.
