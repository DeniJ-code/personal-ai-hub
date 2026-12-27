# How I work with agents

AI coding agents write most of my code. This page describes the rules and the shared memory they work with. The memory itself is a private repository; this page shows the method.

## Why I built it

My projects live in separate repositories. Each one was learning alone, and the same tasks were solved again in each one.

So one private repository holds what all of them should know: shared rules, lessons from mistakes, a catalog of finished features and checklists. Every project's agent can read it.

## How it is built

- A 59-line rules file ships as a plugin in my Claude account. A session-start hook prints it into the agent's context. The script never exits with an error, so it cannot break a session.
- Lessons and catalog stay in the repository. The rules tell the agent to search them before changing code.
- Saving is one command: guard, commit, push. The guard scans for addresses, emails and key patterns. Lesson files merge by union, so two sessions writing at once both keep their lines.

Who does what:

- I decide: the shared rules, product questions, anything that costs money, deleting real data, making a repository public.
- I check: what only a real device shows, questions of taste, content I am responsible for.
- Agents write the code, search the memory first, record new traps, and review each other without seeing the author's conclusions.
- After a big change in a project, its agent updates that project's part of this portfolio in the same session, by a written checklist. It does not change another project's part.
- Always needs my approval, for agents on my server: deleting, pushing, installing, writing outside the agent's own folder, spending money, network commands, secrets. The request is two buttons in Telegram showing the full command. No answer in 15 minutes is a no.
- Never allowed: force-push, rewriting git history, reading `.env` files and keys.

### How this portfolio stays current

Each project owns one part of this portfolio: a marked block in the README and on the page, its rows in the tables, its folder and its image. Everything else is common and waits for my yes.

- Every commit title starts with the name of its part. Before a push, one command reads each new commit and refuses one that changes a part its title does not name, adds an address that is not invented, or puts code into a closed project's folder.
- Something untrue in another project's part is not repaired on the spot. It is written into that project's card for its next session.
- What it buys: a commit that reaches into another project's story is reported, and the history shows which project changed what.
- What it costs: GitHub runs the same check after the push, so there it is an alarm, not a gate. A pull request would not help: the repository is public, and a branch is as visible as `main`.

## One hard decision

Only I change the shared rules. An agent may propose a rule in words and waits for a yes. The save command leaves out any change to the plugin and says so.

- What it buys: every session starts with rules I have read and accepted.
- What it costs: rule changes are not live. Until I upload the plugin again, no project sees them.

## What broke, and what changed

Three lessons from the memory.

**Auto-approval cannot rest on a list of "safe" commands.**

- The trap: commands that look read-only can write and execute, such as `sort -o file` or `find -exec`. A wildcard such as `cat .en?` reads a secret.
- Why: the first word of a command says nothing about its options and wildcards.
- The rule now: allow only known options and send everything unclear to me. Every gap found becomes a test.

**A check that found nothing has to prove it can find something.**

- The trap: the layout checks reported no errors. Then I saw letters outside their circles on my phone. The check had only looked for sideways scrolling.
- Why: zero findings look the same for a good page and a blind check.
- The rule now: break the page on purpose, and the check must report it.

**A rule that is easy to forget needs a guard test, not a note.**

- The trap: in the finance tracker, deleting a category with everything in it had no confirmation. The rule was written down twice.
- Why: CI does not execute notes.
- The rule now: a test walks the source files and fails on a violation.

## Numbers, and how I checked them

Counted or run on 2026-12-27.

| Number | How verified |
|---|---|
| 287 lessons in 24 topics | output of the guard script |
| 59 lines of rules, limit 100 | line count |
| 213 catalog entries from 4 projects | counted in the catalog file |
| 99 checks in 8 test scripts, all pass | ran the test runner |
| 23 tests of the part check, all pass | ran `node --test scripts/part-check.test.mjs` in this repository |
| 30 of the 276 lessons present on 2026-12-26 record a decision, not an incident | counted by reading on that day, not repeated since |

## Evidence

In the private repository (plain text, not links):

- Rules reach every session → `plugin/hooks/session-start.sh`
- Only I change the rules → `plugin/RULES.md`, `scripts/save.sh`
- Two sessions can save at once → `.gitattributes`, `tests/save.test.sh`
- The three lessons → `lessons/autonomous-agents.md`, `lessons/testing.md`

In this repository, the run-time approval:

- What always needs a button → [../telegram-hub/src/auto-freigabe.mjs](../telegram-hub/src/auto-freigabe.mjs)
- The full command is shown, secret files are blocked → [../telegram-hub/src/schutz.mjs](../telegram-hub/src/schutz.mjs)
- No answer in 15 minutes is a no → [../telegram-hub/src/claude-lauf.mjs](../telegram-hub/src/claude-lauf.mjs)
- The gaps from the first lesson are tests → [../telegram-hub/test/sicherheit.test.mjs](../telegram-hub/test/sicherheit.test.mjs)

In this repository, the parts of the portfolio:

- One project, one part → [../CLAUDE.md](../CLAUDE.md)
- The check and its tests → [../scripts/part-check.mjs](../scripts/part-check.mjs), [../scripts/part-check.test.mjs](../scripts/part-check.test.mjs)
- It runs on every push → [../.github/workflows/ci.yml](../.github/workflows/ci.yml)

## Limits

- Only the 59 lines of rules are injected. Reading lessons and catalog is an instruction, not a mechanism.
- The guard does not recognise project domains or personal data.
- Recording a lesson does not fix the code. One card still lists a finding as found and not fixed.
- Approval buttons are not a complete defence. A built-in file read inside the agent's own folder never reaches the approval server.
- Cards go stale between sessions. A script lists what changed since a card was written. Since 2026-12-27 a scheduled session runs it once a week; between two runs a card can still be behind.
- The part check cannot know whether I approved a change of the common part. It only makes such a commit carry the title `Portfolio:`.
- The part check is new. So far it has run on trial commits and on its own commits, not yet on an update that came from another project.
