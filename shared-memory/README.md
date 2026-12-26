# How I work with agents

AI coding agents write most of my code. This page describes the rules and the shared memory they work with. The memory itself is a private repository; this page shows the method.

## Why I built it

My projects live in separate repositories. Each one was learning alone, and the same tasks were solved again in each one.

So one private repository holds what all of them should know: shared rules, lessons from mistakes, a catalog of finished features and checklists. Every project's agent can read it.

## How it is built

- A 58-line rules file ships as a plugin in my Claude account. A session-start hook prints it into the agent's context. The script never exits with an error, so it cannot break a session.
- Lessons and catalog stay in the repository. The rules tell the agent to search them before changing code.
- Saving is one command: guard, commit, push. The guard scans for addresses, emails and key patterns. Lesson files merge by union, so two sessions writing at once both keep their lines.

Who does what:

- I decide: the shared rules, product questions, anything that costs money, deleting real data, making a repository public.
- I check: what only a real device shows, questions of taste, content I am responsible for.
- Agents write the code, search the memory first, record new traps, and review each other without seeing the author's conclusions.
- After a big change in any project, the agent updates this portfolio in the same session, by a written checklist.
- Always needs my approval, for agents on my server: deleting, pushing, installing, writing outside the agent's own folder, spending money, network commands, secrets. The request is two buttons in Telegram showing the full command. No answer in 15 minutes is a no.
- Never allowed: force-push, rewriting git history, reading `.env` files and keys.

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

Counted or run on 2026-12-26.

| Number | How verified |
|---|---|
| 276 lessons in 24 topics | output of the guard script |
| 58 lines of rules, limit 100 | line count |
| 211 catalog entries from 4 projects | counted in the catalog file |
| 70 checks in 6 test scripts, all pass | ran the test runner |
| 30 of the 276 lessons record a decision, not an incident | counted |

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

## Limits

- Only the 58 lines of rules are injected. Reading lessons and catalog is an instruction, not a mechanism.
- The guard does not recognise project domains or personal data.
- Recording a lesson does not fix the code. One card still lists a finding as found and not fixed.
- Approval buttons are not a complete defence. A built-in file read inside the agent's own folder never reaches the approval server.
- Cards go stale between sessions. A script lists what changed since a card was written, but someone has to run it.
