# Wardrobe assistant

A web app for my own wardrobe. I photograph my clothes, and the app tracks what I own, what I wore and what is in the wash. It puts together outfits for the day's weather, a week or a trip.

Closed source. Screens show a local copy with a demo user and generated photos.

## Why I built it

I built it for my own use and for this portfolio. It answers these questions:

- Do I already own something like this? Adding an item shows similar pieces from the closet.
- What do I wear today? The weather, the planned outfit, on request an AI suggestion.
- Was it worth the money? A wear counter and the price per wear for every item.
- What goes into the machine together? Laundry sorted by colour and care label.
- What do I pack? A packing list for the forecast at the destination.

## How it is built

- One Java 25 process (Javalin 7) serves the JSON API and the built React app.
- React 19, TypeScript, Vite, Tailwind CSS 4. Maven builds both parts.
- MySQL 9.7 over plain JDBC, no ORM. Flyway builds the 12 tables from 19 migrations.
- The server removes photo backgrounds itself with ONNX Runtime and a rembg model.
- Optional outside services: OpenRouter (DeepSeek) for outfit suggestions, Open-Meteo for weather, SMTP for the reset mail.
- Passwords are hashed with BCrypt. A rate limiter sits in front of login, registration and password reset.
- German, English and Russian, light and dark, installable as a PWA.
- An AI coding agent (Claude Code) wrote the code. Its instructions and the traps found on the way are in the repository: `CLAUDE.md` and `gotchas.md` (143 entries).

```
 Browser (React 19, PWA)
      |
      |  HTTPS, JSON, session cookie
      v
 Javalin 7 on Java 25  ------------------  one process, one JAR
   |  /api/v1/...   43 routes
   |  /             the built React app (static files)
   |
   +--> MySQL 9.7 (JDBC)      tables from 19 Flyway migrations
   +--> photo folder on disk  original + cut-out per upload
   +--> ONNX Runtime          background removal, on the same server
   |
   +--> OpenRouter (DeepSeek) outfit suggestion, details from a photo   [optional, paid]
   +--> Open-Meteo            place search and weather                   [optional, free]
   +--> SMTP                  "forgot password" mail                     [optional]
```

## One hard decision

Background removal runs on the app's own server, not in the browser and not through an outside service.

The reason in `CLAUDE.md`: it is free, and a model in the browser would be too heavy for weak phones.

- What it buys: no cost per photo. A photo leaves the server only if the user asks the AI to read it.
- What it costs in memory: about 450 MB of RAM and one second per photo, one photo at a time.
- What it costs in quality: the small free model takes along whatever touches the garment, such as a cushion. So the app always keeps the original too.

## What broke, and what changed

The login rate limiter could be bypassed by sending many requests at once.

The app allows 5 wrong passwords, then a 15-minute wait. The limiter read the counter, checked the password, then counted. A BCrypt check is slow, so 40 simultaneous requests all saw the counter at zero.

A security review of the project found it. What changed on 2026-12-22:

- The limiter counts the attempt before any work and takes it back only when the login succeeds.
- The same mistake existed for password reset links. They are now counted under a row lock, as the first statement of the transaction.
- A test sends 40 logins with a wrong password at once and expects exactly 5 answers `401` and 35 answers `429`. It passed in the run below.

## Numbers, and how I checked them

One run on 2026-12-26 in a clean copy, with JDK 25 and MySQL 9.7 in Docker. It took 1 min 30 s.

| Number | How verified |
|---|---|
| 164 backend tests, 0 failures, 0 skipped | the `./mvnw -B verify` command above, Surefire summary; 48 run against the real database |
| 526 frontend tests in 66 files, all passed | same run, Vitest summary |
| Start bundle 129.6 KB JavaScript, 26.6 KB CSS (gzip); budgets 140 and 30 | printed by the size script in the same build |
| 19 migrations applied on an empty database | 19 rows with `success = 1` in `flyway_schema_history` |

## Evidence

Paths are inside the private repository: plain text, not links.

- Simultaneous logins cannot pass the rate limiter → `src/test/java/wardrobe/AngriffTest.java`, `src/main/java/wardrobe/Bremse.java`
- The start bundle cannot grow unnoticed → `frontend/scripts/groesse.mjs`
- Every page is checked for accessibility errors → `frontend/src/barrierefrei.test.tsx`
- A user can export and import all their data → `src/main/java/wardrobe/MeineDaten.java`, `src/test/java/wardrobe/MeineDatenTest.java`
- The schema is reproducible from nothing → `src/main/resources/db/migration/`, `docs/datenmodell.md`
- The traps are written down → `gotchas.md`

## Screens

All screens show a local copy with the built-in demo user, interface language English. The 16 demo wardrobe photos are generated images, not photographs.

![Desktop closet view with clothes hanging on a rail, a camel coat lit in the middle](shots/desktop-rail.webp)

The closet as a clothes rail. The item in the middle is lit.

![Phone closet view as a grid of four garment photos with names and colours](shots/phone-grid.webp)

The same closet as a grid.

![Phone detail view of a camel coat with colour, size, season, washing and price per wear](shots/phone-item.webp)

One item opened: colour, size, season, care label, and the purchase price with the price per wear.

![Phone "Today" screen with a weather card and five garments planned for the day](shots/phone-today.webp)

"Today": weather and the planned outfit. The weather values are invented. The weather service was unreachable during capture, so a local stand-in answered under its label.

![Phone view of an outfit of five pieces arranged inside a glass cube](shots/phone-glass-cube.webp)

A saved outfit in a glass display cube that turns by dragging. Pure CSS 3D.

![Desktop diary with a month calendar of small garment photos and the pieces worn on one day](shots/desktop-diary.webp)

The diary: the month on the left, the pieces worn on the selected day on the right. Planned days have a dashed outline.

![Phone laundry list sorted into lights, darks, colours and hand wash with a maximum temperature each](shots/phone-laundry.webp)

Laundry sorted into loads by colour and care label, each with its highest safe temperature.

![Phone wish list where a wish for winter boots shows a similar pair already owned](shots/phone-wishlist.webp)

The wish list. Each wish shows similar pieces that already hang in the closet.

## Limits

- The app is not on a public server yet.
- Not verified: the AI features (paid model, not called) and real weather data.
- Known defect, not fixed: on a 390 px phone the suitcase page gets wider than the screen for trips with 7 or more forecast days.
- Closed source. You cannot run it or open the evidence paths.
- Code, documents and demo item names are in German.
- The git history (105 commits, 2026-10-05 to 2026-12-22) stays private.
