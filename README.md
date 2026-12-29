# Mintmark

A small token console for granting and spending credits. Switch accounts in the header, preview a transaction, then check the updated balance and ledger. Maya has multiple pages of activity, Omar has a short history and Sofia starts at zero.

## Run locally

Use Node 22.12+ (tested on 22.23), pnpm 10.34.10 and Docker Compose v2. Run these commands in order.

```sh
git clone https://github.com/noahwillson/mintmark.git
cd mintmark
cp api/.env.example api/.env
docker compose up -d --wait
pnpm install --frozen-lockfile
pnpm db:setup
pnpm dev
```

Open [the dashboard](http://localhost:5173). Vite proxies /api to Nest on port 3185. PostgreSQL listens on loopback port 55731. If pnpm is unavailable, replace each pnpm invocation with `npx --yes pnpm@10.34.10`.

The setup script generates Prisma Client, applies migrations and seeds three accounts through the same transaction logic as the API. Rerunning it preserves existing activity. Stop the app with Ctrl+C and run `docker compose down` to stop PostgreSQL while keeping its volume.

## Try live updates

Open the dashboard in two windows with the same account. Grant or spend in one and the other updates without a reload.

## Verify

```sh
pnpm test
pnpm build
NODE_ENV=production PORT=3199 pnpm start
```

Open [the production build](http://127.0.0.1:3199). Nest serves both the compiled frontend and API. Tests require the local database with schema creation privileges. Jest migrates a random schema and drops that schema after the suite. Use only a development database.

## Try a retry

With the dev server running, run this block twice. Both responses should have the same entry ID and the balance should increase just once. Change the amount while retaining the key to see HTTP 409.

```sh
curl -i http://127.0.0.1:3185/api/accounts/omar/entries \
  -H 'Content-Type: application/json' \
  -d '{"key":"42fe2700-48d5-4a87-a111-330fafe03313","kind":"GRANT","amount":50,"note":"Demo"}'
```

| Method | Route | Result |
| --- | --- | --- |
| GET | /api/accounts | Seeded users |
| GET | /api/accounts/:id | Balance, totals, reconciliation and eight most recent posted entries |
| GET | /api/accounts/:id/events | Live updates: a server-sent event when the account changes |
| POST | /api/accounts/:id/entries | Original receipt for a GRANT or SPEND |

Use the returned next value as the before query parameter for older rows. The optional kind filter accepts GRANT or SPEND. A successful write or replay returns 200. Errors include invalid input (400), missing account (404), key conflict (409), insufficient funds or balance cap (422).

## System design

![System design: request flow, two competing spends, tables, retries and the balance check](docs/system-design.svg)

The [editable board](docs/system-design.excalidraw) opens in Ibex or Excalidraw.

## Deploy

The [Dockerfile](Dockerfile) builds one image that serves the dashboard and the API. It works on any host that runs containers and has PostgreSQL.

| Variable | Value |
| --- | --- |
| DATABASE_URL | Your PostgreSQL connection string (required) |
| PORT | Port to listen on. Most hosts set it for you. Default 3185 |

On start, the container applies migrations, adds the demo users if they are missing and starts the app. Use /api/accounts as the health check path. Run one copy, because live updates only reach tabs connected to the same copy.

## Project map

- [Write path and reconciliation](api/src/accounts/accounts.service.ts)
- [Schema](api/prisma/schema.prisma) and [database constraints](api/prisma/migrations/001_init/migration.sql)
- [Integration tests](api/test/ledger.test.ts)
- [Dashboard](web/src/main.tsx) and [transaction form](web/src/Transfer.tsx)
- [Decisions and limitations](NOTES.md)

The button is adapted from [shadcn/ui](https://ui.shadcn.com/) under its [MIT license](web/SHADCN-LICENSE.md). This is an unauthenticated demo with synthetic accounts. Anyone who can open it can grant tokens, so use demo data only.
