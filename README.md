# personal-ai-hub

**The tools I use every day, with the repairs on show.**

I build what I need and then live with it. AI agents write most of the code under my rules. I decide what gets built, check the result in daily use and approve anything risky. I am looking for a first role in backend and AI engineering.

Every project below is a short true story: one hard decision or one repair, and the file that proves it. The same content as one page: [denij-code.github.io/personal-ai-hub](https://denij-code.github.io/personal-ai-hub/).

*Kurzfassung auf Deutsch am Ende.*

## What is here

| Project | What it is | In this repository |
|---|---|---|
| [learning-companion](#learning-companion) | My study app with an AI tutor and Linux exercises | Code, tests, setup guide |
| [gym-tracker](#gym-tracker) | My workout log, usable without a connection | Code, tests, setup guide |
| [telegram-hub](#telegram-hub) | One Telegram group as the control room for my agents | Code, tests, setup guide |
| [Moneyflowr](#moneyflowr) | My finance tracker for browser and phone | Case study and screens, no code |
| [Wardrobe-Assistant](#wardrobe-assistant) | My wardrobe app with laundry, weather and outfits | Case study and screens, no code |
| [Shared memory](#how-i-work-with-agents) | The rules and lessons all my agents work with | Description of the method, no code |
| [A tajwid learning site](#a-tajwid-learning-site) | An invite-only learning site | A short note |

The first three run on one small Linux server and are reachable only inside my private network.

<!-- part:learning-companion -->

## learning-companion

<img src="docs/img/learning-companion.webp" width="210" align="right" alt="learning-companion on a phone: the learning path with the next lesson and the pace against the plan. The interface is in Russian.">

My study app: a learning path with a pace indicator, a tutor that reads only my own notes, voice input, and git and Linux exercises in a browser terminal.

**One hard decision.** The tutor is the Claude Code command line, started as a child process, instead of an agent loop I would have to write and secure myself. The process gets read-only tools, loads none of the server's own instructions, and has every API key removed from its environment. The cost: it depends on a login that expires, and every answer is a spawned process with its own time limit.

**What broke, and what changed.** On Node 22 one test was cancelled while the summary still said 0 failed. The fake process in the test kept nothing alive, so the runner gave up on it. The fake now behaves like a real process, and a second test starts a real child that ignores the polite stop signal and must be killed. The rule I kept: only exit code 0 counts as green.

**Evidence**

- The tutor is locked down → [learning-companion/src/assistent/lauf.mjs](learning-companion/src/assistent/lauf.mjs)
- Exercises run without network, read-only and time-limited → [learning-companion/src/sandbox/docker.mjs](learning-companion/src/sandbox/docker.mjs)
- The repaired test → [learning-companion/test/assistent.test.mjs](learning-companion/test/assistent.test.mjs)

Code and setup: [learning-companion/](learning-companion/)

<br clear="right">

<!-- /part:learning-companion -->

<!-- part:gym-tracker -->

## gym-tracker

<img src="docs/img/gym-tracker.webp" width="210" align="right" alt="gym-tracker on a phone: four sets of an exercise, two of them done, with a running rest timer. The interface is in German.">

My workout log. It replaced a bloated fitness app, works with bad reception in the gym and keeps phone and PC in step.

**One hard decision.** Both devices keep the full state, and the server merges it by fixed rules instead of letting the last write win. One module holds the rules and runs on the phone and on the server. A finished workout is never brought back, and a deleted one stays deleted. The cost: plan edits merge per training day, not per exercise, and "newer" trusts the device clocks. The whole state travels on every sync, which is fine for one person and not a design for many.

**What broke, and what changed.** A state file that was readable but not a valid state was replaced by the empty start plan without a word, and two writes later the original was gone. A file that was not readable at all stopped the server at start. Now the damaged file is moved aside under a dated name, one line is logged, and later writes cannot touch the copy. The tests were written first and failed against the old code.

**Evidence**

- The merge rules → [gym-tracker/public/shared.js](gym-tracker/public/shared.js)
- A finished workout is not revived, a deleted one stays deleted → [gym-tracker/test/merge.test.mjs](gym-tracker/test/merge.test.mjs)
- A damaged file is kept → [gym-tracker/test/store.test.mjs](gym-tracker/test/store.test.mjs)

Code and setup: [gym-tracker/](gym-tracker/)

<br clear="right">

<!-- /part:gym-tracker -->

<!-- part:telegram-hub -->

## telegram-hub

<img src="docs/img/telegram-hub.webp" width="330" align="right" alt="telegram-hub: I ask an agent to delete a test file, and it answers with an approval request that shows the exact command and two buttons, yes and no. The chat is in German.">

One Telegram group as the control room for several Claude Code agents on a Linux server. Each topic is one agent with its own folder and rights. It replaced opening a terminal for every project, which was too slow on the phone.

**One hard decision.** Safe steps run without a button, and only risky steps wait for my tap. Approving everything by hand was not usable. The cost: every command that runs without a button is a command the code must understand correctly.

**What broke, and what changed.** The auto-approval trusted command names that look read-only. But `sort -o` writes a file, `find -exec` runs anything, and a wildcard such as `cat .en?` reads a secret. The approval button also cut a command off after 600 characters, so a long command could hide its end. Now options are checked and not only names, wildcards are expanded the way the shell does it, the button shows up to 3000 characters, and secret files are blocked outright. Every gap that was found became a test. No source says a gap was ever used.

**Evidence**

- What always needs a button → [telegram-hub/src/auto-freigabe.mjs](telegram-hub/src/auto-freigabe.mjs)
- The button hides nothing, secret files are blocked → [telegram-hub/src/schutz.mjs](telegram-hub/src/schutz.mjs)
- Every gap as a test → [telegram-hub/test/sicherheit.test.mjs](telegram-hub/test/sicherheit.test.mjs)

Code and setup: [telegram-hub/](telegram-hub/)

<br clear="right">

<!-- /part:telegram-hub -->

<!-- part:moneyflowr -->

## Moneyflowr

<img src="docs/img/moneyflowr.webp" width="210" align="right" alt="Moneyflowr on a phone: spending this month against the budget, a bar for each of the last seven days and a warning that one category is over its budget. All figures are invented.">

My finance tracker for browser and phone: expenses, budgets, goals, debts, recurring payments and investments. Next.js for the pages, a small Go service for every write, PostgreSQL underneath. Closed source. The screens show a local copy with invented data.

**One hard decision.** A destructive database change stops the site instead of being applied automatically. The cost: a careless change takes the site down until a person has made a backup. The gain: no deploy can delete data silently.

**What broke, and what changed.** The last instalment of a debt was refused. The limit was computed in floats, where 100.30 minus 50.20 is not 50.10. Amounts are now decimal from the form to the database, and a test pays exactly that instalment.

Case study with eight screens: [moneyflowr/](moneyflowr/)

<br clear="right">

<!-- /part:moneyflowr -->

<!-- part:wardrobe-assistant -->

## Wardrobe-Assistant

<img src="docs/img/wardrobe-assistant.webp" width="210" align="right" alt="Wardrobe-Assistant on a phone: a camel coat hangs on a clothes rail between two other pieces, with search and filters above. The photos are generated images.">

My wardrobe on a clothes rail: what I own, what I wore, what is in the wash, and outfits for the weather. One Java process serves the API and the React app, with MySQL underneath. Closed source. The screens show a local copy with a demo user, and the demo photos are generated images.

**One hard decision.** Photo backgrounds are removed on the app's own server, not in the browser and not by an outside service. The cost: about 450 MB of memory and a small model that sometimes keeps what touches the garment. The gain: no cost per photo, and a photo does not leave the server.

**What broke, and what changed.** Forty logins sent at once all got past the rate limiter, because it counted only after the slow password check. It now counts first, and a test repeats the attack.

Case study with eight screens: [wardrobe-assistant/](wardrobe-assistant/)

<br clear="right">

<!-- /part:wardrobe-assistant -->

<!-- part:shared-memory rows="Shared memory|Gemeinsames Gedächtnis" -->

## How I work with agents

I decide what to build and why, set the tasks, use the result every day, and answer for the design and for safety. Agents write most of the code under my rules.

| | |
|---|---|
| I decide | The shared rules, what a product does, anything that costs money, deleting real data, making a repository public |
| I check | What only a real device shows, questions of taste, content I am responsible for |
| Agents do | Write the code, search the shared memory first, record every new trap, review each other's work |
| Waits for my yes | Deleting, pushing, installing, writing outside the agent's folder, network commands, secrets. No answer in 15 minutes is a no |

My projects live in separate repositories, and each one used to learn alone. Now one private repository holds what all of them should know: 59 lines of rules printed into every session, 287 written lessons in 24 topics, a catalog of 213 finished features and 99 automatic checks.

Three lessons from it:

- **Auto-approval cannot rest on a list of safe commands.** The first word of a command says nothing about its options. Allow only known options and send everything unclear to me.
- **A check that found nothing has to prove it can find something.** Break the page on purpose, and the check must report it.
- **A rule that is easy to forget needs a guard test, not a note.** The build does not run notes.

This portfolio follows the third lesson. Each project keeps its own part of it current, and a check refuses a commit that changes another project's part: [scripts/part-check.mjs](scripts/part-check.mjs).

The method in full, with its limits: [shared-memory/](shared-memory/)

<!-- /part:shared-memory -->

<!-- part:tajwid-site rows="A tajwid learning site" -->

## A tajwid learning site

<img src="docs/img/tajwid-site.webp" width="210" align="right" alt="The tajwid site on a phone: a welcome step over the first lesson and a path of Arabic letters. The interface is in Russian.">

An invite-only website that teaches tajwid, the rules of reciting the Quran. Plain HTML, CSS and JavaScript, no framework. Closed source and not linked here.

- Content pipeline: a build script checks every lesson against a written format and every Quran quotation word for word against a reference text.
- Works offline after the first visit: a service worker checks every file against a hash from the build, so an update cannot mix two versions. A finished lesson waits in a browser queue with an id made on the device, and the database accepts each id once per user.
- Group chat with voice messages, quiz duels, a shared weekly goal and push notifications, without a server of my own. The database holds a queue, a schedule in the database runs it, and one small hosting function sends the pushes. The cost: a notification can arrive up to about five minutes late.
- Children's mode: a parent creates profiles for children inside their own account, with shorter lessons and a four-digit code to switch back. A child has no login: every call runs as the parent, and the database checks that the child is theirs. The code is enforced by the database, not the page: a function runs before every API request and refuses adult data to any session that has not entered the code, so signing out and in again no longer bypasses it. The cost: switching to a child needs a connection, and a parent's other devices ask for the code once.
- Database rules: row-level security on every table, writes only through functions that check them.
- Audit on 2026-12-27 (security, usability, accessibility, screen sizes): no critical finding. Repaired after it: a member removed from a group could return through the old invite link, and a finished lesson not yet sent could be lost on sign-out.

Limits: signing in and the group table need a connection, offline use, voice messages and push delivery are not yet tested on a real phone, the database does not verify lesson locks and points, and it has no automatic checks on push.

<br clear="right">

<!-- /part:tajwid-site -->

## Checks

Run on 2026-12-26, on Node.js 22 and 24. Only exit code 0 counts as green.

| Project | Result | Command |
|---|---|---|
| gym-tracker | 15 tests, 15 pass | `npm test` |
| learning-companion | 152 tests, 150 pass, 2 skipped because they need Docker | `npm ci && npm test` |
| telegram-hub | 43 tests, 43 pass | `npm test` |
| Wardrobe-Assistant, closed | 164 backend tests and 526 frontend tests pass | see the [case study](wardrobe-assistant/) |
| Moneyflowr, closed | 4,767 web tests and 545 Go test functions pass | see the [case study](moneyflowr/) |

The three suites in this repository run on every push: [.github/workflows/ci.yml](.github/workflows/ci.yml).

## Limits

- Agents wrote most of the code. What I can explain best is learning-companion and gym-tracker, which is why they come first.
- The user of these tools is me. Nothing here has been tested with many users or under load.
- Moneyflowr, Wardrobe-Assistant and the tajwid site are closed, so their evidence cannot be opened from here.
- The interfaces of the first three projects are in German or Russian, and their code comments are in German.
- The history of this repository starts with a clean copy. Earlier history, real data and private plans are not part of it.

## Licence

The code in this repository is under the MIT licence, see [LICENSE](LICENSE). Screens and case studies of the closed projects are not covered by it. The fonts of the page have their own licence, see [docs/fonts/LICENCE.txt](docs/fonts/LICENCE.txt).

## Deutsch

**Die Werkzeuge, die ich jeden Tag benutze, mit den Reparaturen dazu.**

Ich baue, was ich selbst brauche, und benutze es dann jeden Tag. KI-Agenten schreiben den größten Teil des Codes nach meinen Regeln. Ich entscheide, was gebaut wird, prüfe das Ergebnis im Alltag und gebe alles Riskante selbst frei. Ich suche einen Einstieg in die Backend- und KI-Entwicklung.

- **learning-companion**: meine Lern-App mit Lernpfad, einem Tutor, der nur meine eigenen Notizen liest, und Linux-Übungen im Browser-Terminal.
- **gym-tracker**: mein Trainingstagebuch. Es funktioniert auch ohne Empfang im Studio und gleicht Handy und PC ab, ohne ein Training zu verlieren.
- **telegram-hub**: eine Telegram-Gruppe als Steuerzentrale meiner Agenten. Ungefährliche Schritte laufen allein, riskante warten auf meinen Knopfdruck.
- **Moneyflowr**: mein Finanz-Tracker für Browser und Handy. Der Code ist nicht öffentlich, hier stehen Beschreibung und Bildschirme mit erfundenen Daten.
- **Wardrobe-Assistant**: mein Kleiderschrank als App, mit Wäsche, Wetter und Outfits. Der Code ist nicht öffentlich, hier stehen Beschreibung und Bildschirme mit Demodaten.
- **Gemeinsames Gedächtnis**: Regeln und aufgeschriebene Lehren, mit denen alle meine Agenten arbeiten.

Zu jedem Projekt steht oben eine schwierige Entscheidung oder eine Reparatur und die Datei, die sie belegt.
