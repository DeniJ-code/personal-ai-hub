# Working in this repository

This repository is Deni's public portfolio and the home of three apps: `learning-companion`, `gym-tracker` and `telegram-hub`. Everything pushed to `main` is public at once, and GitHub Pages publishes `docs/` from it.

## Keep the portfolio current

After a big change in any of Deni's projects (a new project, a large feature, a serious repair, a hard decision), or when something written here is no longer true, update the portfolio in the same session, without waiting for a reminder. The full procedure is `checklists/portfolio.md` in the private `dev-brain` repository.

One project appears in several places. Change all of them together:

- `README.md`: the table at the top, the project's section, the checks, the limits and the German part
- `docs/index.html`: the project's tag, a short version of the README section
- `<project>/README.md`: the case study or the app's own description

## What must not appear

- Personal data beyond the first name.
- Code of closed projects. `moneyflowr/`, `wardrobe-assistant/` and `shared-memory/` hold a `README.md` and `shots/`, nothing else.
- Real data in screens. Use a local copy with invented data and say so.
- Claims without a source. Every number was measured, and a "repair" is something that really broke.

Ask Deni before publishing code that is not here yet, before showing a project made for other people, and before changing the page's look or the sentences about Deni.

## Checks

- `npm test` in each app folder. Only exit code 0 counts as green. `learning-companion` needs `npm ci` first.
- Open `docs/index.html` at 390 and 1440 pixels wide: nothing overflows, every image is visible.
- No force-push. Commits carry a noreply address, never a private one.
