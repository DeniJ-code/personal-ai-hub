# Working in this repository

This repository is Deni's public portfolio and the home of three apps: `learning-companion`, `gym-tracker` and `telegram-hub`. Everything pushed to `main` is public at once, and GitHub Pages publishes `docs/` from it.

## Keep the portfolio current

After a big change in any of Deni's projects (a new project, a large feature, a serious repair, a hard decision), or when something written here is no longer true, update the portfolio in the same session, without waiting for a reminder. The full procedure is `checklists/portfolio.md` in the private `dev-brain` repository.

One project appears in several places. Change all of them together:

- `README.md`: the row in the table at the top, the project's section, its row in the checks and its line in the German part
- `docs/index.html`: the project's tag, a short version of the README section
- `<project>/README.md`: the case study or the app's own description

## One project, one part

Each project keeps its own part current, from a session of its own repository. A session changes its part and nothing else.

A part is:

- the block between `<!-- part:NAME -->` and `<!-- /part:NAME -->` in `README.md` and in `docs/index.html`
- the rows in the `README.md` tables and in the German list that start with the project's name
- the folder `NAME/` and the image `docs/img/NAME.webp`

The parts are `learning-companion`, `gym-tracker`, `telegram-hub`, `moneyflowr`, `wardrobe-assistant`, `shared-memory` and `tajwid-site`. The first three belong to sessions of this repository. Which repository owns each of the others is written in the private `dev-brain` repository, in `projects/personal-ai-hub.md`.

Everything outside the marks is the common part: the opening text, the headings and the order of the projects, the limits, the page's look, this file, `scripts/` and `.github/`. It changes only after Deni's yes.

- Every commit title starts with the name of its part: `Moneyflowr: ...`, `Tajwid site: ...`, `gym-tracker, telegram-hub: ...`. A change of the common part is titled `Portfolio: ...`.
- Something untrue in another project's part: do not repair it. Write it into that project's card in `dev-brain` as "Ждёт портфолио: ..." and tell Deni in one sentence. The one exception is a leak (a surname, an address, a server name, real data in a screen): remove it at once, wherever it is, and tell Deni.
- A part stays short. A stronger story replaces a weaker one in `README.md` and on the page, and the full history goes into `<project>/README.md`. A part without its own folder keeps at most five points.
- A new project adds its own block with its rows: in `README.md` after the last project's section and before "How I work with agents", on the page before the tajwid tag. Its folder holds `README.md` and `shots/*.webp` only, until Deni says its code may be public. Two common lines list or count the projects: the sentence about closed projects under "Limits" and the `description` in the head of the page. The new project may correct these two in a separate commit titled `Portfolio: ...`.
- In doubt whether a change is big enough to show: do not publish it. Tell Deni in one sentence what happened and that it is not in the portfolio.

## What must not appear

- Personal data beyond the first name.
- Code of closed projects. `moneyflowr/`, `wardrobe-assistant/` and `shared-memory/` hold a `README.md` and `shots/`, nothing else.
- Real data in screens. Use a local copy with invented data and say so.
- Claims without a source. Every number was measured, and a "repair" is something that really broke.

Ask Deni before publishing code that is not here yet, before showing a project made for other people, and before changing the page's look or the sentences about Deni.

## Checks

- `npm test` in each app folder. Only exit code 0 counts as green. `learning-companion` needs `npm ci` first.
- Before every push, after the commit: `node scripts/part-check.mjs --as NAME` with the name of your part, or without `--as` in a session of this repository. It lists what each new commit changes and refuses a commit that leaves its part, a private address, and code in a closed project's folder. Exit code 0 is the only pass. GitHub runs the same check on every push; if it turns red there, repair it at once. Its own tests: `node --test scripts/part-check.test.mjs`.
- Open `docs/index.html` at 390 and 1440 pixels wide: nothing overflows, every image is visible.
- No force-push. Commits carry a noreply address, never a private one.
