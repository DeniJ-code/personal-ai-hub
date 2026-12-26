# Moneyflowr

A personal finance tracker for the browser and the phone: expenses, budgets, savings goals, debts, recurring payments, investments and an optional company mode with invoices. An MCP server and a REST API let an AI assistant work with the data.

Closed source. Screens show a local copy with invented data.

## Why I built it

I wanted one place for daily spending, fixed costs, savings and investments, with an expense entered on the phone in a few seconds.

I also wanted to trust the numbers. My notes fix three rules. Every headline figure has exactly one definition. "Spent this month" counts only what was logged. Income counts only once the amount that arrived is confirmed.

## How it is built

- Web app: Next.js 16, React 19, TypeScript, Tailwind.
- PostgreSQL 16 with one Prisma schema of 34 models. Prisma does all the reading.
- Every write goes through a separate Go service: `net/http`, hand-written SQL through `pgx`, no ORM.
- Each write is one SQL transaction that takes the row lock it needs. Rules such as "never pay more than the debt" sit in the statement itself, so they hold when two requests arrive at once.
- Money travels as decimal strings and is stored as `numeric`. A JSON number in an amount field is rejected.
- AI access: the app is its own OAuth 2.1 authorization server and an MCP server with 16 tools. Every request is logged for the user to see.
- Docker Compose on one server. GitHub Actions deploys only after the checks pass.
- AI coding agents wrote most of the code: 655 of 1,114 commits carry an AI co-author line. I decide what the product does. Decisions and traps are written down for the next session.

```
Browser / Android app
        |  HTTPS
   reverse proxy
        |
   Next.js app  ---- reads (Prisma) --------------------+
        |                                               |
        |  writes: HTTP + shared secret                 v
        +------------>  Go service  ---- SQL ---->  PostgreSQL 16
                        (one package per domain,
                         not reachable from outside)

   AI assistant / script --- OAuth token or API token ---> /mcp, /api/v1 (in the Next.js app)
```

## One hard decision

A destructive database change stops the site instead of being applied automatically.

The app container applies the Prisma schema at every start. Until 2026-09-24 it did so with `--accept-data-loss`, so a dropped column or a narrowed type was executed without asking. The flag was removed on purpose. Now such a change makes the command fail. The deploy turns red and the site answers 502 until someone takes a backup and runs the push by hand.

- What it buys: no deploy can delete production data silently.
- What it costs: a careless schema change takes the site down and needs a person.

My notes: "downtime you are told about instead of data loss you are not."

## What broke, and what changed

The last instalment of a debt was refused.

The first version (2026-05-01) read the paid amount, computed the new value in JavaScript and wrote it. Under PostgreSQL's default isolation, two payments arriving together could both pass the "does not exceed the total" check.

The fix of 2026-07-04 made the check part of the write, but computed the limit with floats. 100.30 − 50.20 is 50.099999999999994 in floats, so an exact final payment of 50.10 was rejected. It stayed that way for almost three months.

What changed:

- 2026-09-24: the limit is computed in decimal arithmetic, and typed amounts go through the one money parser instead of `parseFloat`.
- 2026-09-27: the statement moved into the Go service. PostgreSQL computes the bound in `numeric`.
- A regression test pays 50.10 and then exactly 50.20 on a debt of 100.30 and expects the debt to be settled. It passed in the run below.

## Numbers, and how I checked them

All run on 2026-12-26 against a throwaway local PostgreSQL 16.

| Number | How verified |
|---|---|
| 4,767 Jest tests in 320 files passed, 9 skipped, 0 failed | ran `npx jest --ci` |
| 545 Go test functions in 27 packages, all passed | ran `TZ=UTC go test -p 1 -json ./...` against a test database, counted the pass events |
| Type check, lint with zero warnings allowed, `go vet`: all exit 0 | ran `tsc --noEmit`, `eslint --max-warnings 0`, `go vet` |
| 16 MCP tools | connected a local client through the real OAuth flow, called `tools/list` |
| 1,114 commits, 655 with an AI co-author line | `git log`, filtered for co-author lines naming an AI model |

## Evidence

Paths are inside the private repository: plain text, not links.

- Every write goes through the Go service → `go-backend/cmd/server/main.go`
- An amount is never a float → `go-backend/internal/expenses/handlers.go`, `lib/money.ts`
- Invoice numbers stay consecutive when created in parallel → `go-backend/internal/invoices/store_test.go`
- The exact final payment of a debt is accepted → `go-backend/internal/debts/store_test.go`
- AI and API routes open only with a token → `__tests__/lib/api-auth-enforcement.test.ts`

## Screens

All data belongs to a made-up person. Investment prices and exchange rates in the screens are invented stand-ins, because the capture machine had no access to the real providers. The app has a dark theme only.

![Phone month overview with spending against the monthly budget, a seven-day bar chart and an over-budget warning](shots/phone-dashboard.webp)

Month overview: spent against the budget, the last seven days, and a warning for the one category over its limit.

![Phone form for adding an expense with amount, name, category chips and a budget preview line](shots/phone-add-expense.webp)

Adding an expense. The line above the button shows what it does to that category's budget before saving.

![Desktop analytics page with total spent, total income, net saved, monthly bars and a category breakdown](shots/desktop-analytics.webp)

Three months of analytics. The small print states the definitions: logged expenses only, confirmed income only.

![Desktop list of recurring payments grouped by category with next payment dates and amounts](shots/desktop-recurring.webp)

Fixed costs and income per month, payments grouped by category, with a cancellation date where one is set.

![Desktop investments page with portfolio value, allocation bar and a positions table](shots/desktop-investments.webp)

Positions with average price, current price, value and gain or loss. Prices and the dollar rate are stand-ins.

![Phone view of one invoice with number, client, dates, two line items and the total](shots/phone-invoice.webp)

Company mode: one invoice with its line items and status. The client is invented.

![Phone consent screen asking whether to allow an AI assistant to connect, with a separate checkbox for changes](shots/phone-connect-ai-consent.webp)

The consent screen a connection request lands on: what the assistant may read, and a separate switch for changes. Local copy, hence the localhost address.

![Desktop settings page listing one connected AI assistant with its rights and an opened access log](shots/desktop-connect-ai.webp)

Connected apps with the access log open: when the assistant read which area and how many entries. Local copy, hence the localhost addresses.

## Limits

- Closed source. You cannot run it or open the evidence paths.
- It runs on my private server, for me alone. Sign-up, paid plans (Stripe), the Android build and the AI connection are in the code and tested, but not in use.
- The CI workflows were read for this page, not run. `npm audit` and `govulncheck` were not run.
