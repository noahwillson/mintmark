# Notes

The task says to treat tokens like money, so I focused on two rules:

1. A user can never spend more than they have.
2. The same spend is never charged twice.

I kept everything else small so these two are easy to check.

## Assumptions

- Users are seeded. There is no login, as the task allows.
- Tokens are whole numbers. One transaction can be from 1 to 1,000,000,000, and a balance can't go above 1,000,000,000. I chose this limit for the demo, and it fits in a normal PostgreSQL integer.
- Grants need a key too, not only spends. Without it, a double click on "grant" would give free tokens.
- Transactions are only added, never edited or deleted by the app.

## Stack

**NestJS and React.** I'm familiar with them the most, so I could spend my time on the credits logic instead of on learning tools.

**PostgreSQL.** I needed transactions, row locks and unique constraints, and PostgreSQL has all of them. SQLite would be easier to run, but it allows one writer at a time for the whole database. With PostgreSQL, two different users don't block each other's rows. The cost is one more service to run, so I added a Docker Compose file.

**Prisma** for migrations and typed queries. I wrote the row lock in raw SQL.

## How a spend works

Everything here happens in one database transaction:

1. Lock the user's row with `SELECT ... FOR UPDATE`. Another write for the same user has to wait.
2. Look for the key. If it was already used with the same details, return the original result. If the details are different, return a 409.
3. Check the balance.
4. If it's enough, update the balance and save the transaction. If one of them fails, both are rolled back.

The database also has its own checks: the balance can't go below 0, and a key is unique per user. If there is a bug in my code, the database still refuses.

**Why a lock and not one `UPDATE ... WHERE balance >= amount`?** That also prevents overspending, and it uses fewer queries. I chose the lock because I also need to check the key and save rejected spends, and it's easier to follow when these steps run in order. The trade-off is that writes for one user run one at a time.

**Rejected spends are saved too.** If a spend is rejected and the user gets a grant later, retrying with the same key is still rejected. One key always gives one answer. To try again, the user makes a new spend with a new key. Rejected spends don't change the balance and don't show in the history.

## When the reply is lost

If the server saves the spend but the reply never arrives, the browser doesn't know what happened. So the UI saves the request before sending it, tells the user we don't know if it went through, and lets the user retry with the same key. If the first one worked, they get the original result and aren't charged again.

The request is kept in session storage, so closing the tab loses it. In a real product, I would use an ID that is saved somewhere permanent, like the ID of the job that used the tokens.

## Extras: reconciliation and live updates

### Reconciliation

The balance is stored on the user, so I don't have to add up the whole history on every spend. The risk is that the balance and the history could stop matching. The dashboard compares them on every load and shows "Verified" or "Doesn't match".

It only reports a mismatch and doesn't fix it, because someone should find out why it happened first. It also can't catch two mistakes that cancel each other out.

### Live updates

If you change a balance in one tab, other tabs showing the same user update without a reload. I used Server-Sent Events (SSE): each tab keeps one connection open, and the server uses it to say "something changed". Then the tab loads the new data from the normal endpoint, so the balance on the screen always comes from the database.

**Why SSE and not WebSockets or polling?** Updates only go one way, from the server to the browser, so I don't need WebSockets. Polling is simpler, but every open tab would keep adding up the history even when nothing changed. The browser also reconnects by itself with SSE, and the tab reloads the data when it does, so it doesn't miss a change.

The limits: a tab only hears about changes made through the same copy of the API. With more copies, I would use PostgreSQL `LISTEN/NOTIFY` to tell all of them. The balance stays correct either way, the other tab would just update later. Also, browsers allow about 6 open connections to one site over HTTP/1.1, so many open tabs would need HTTP/2.

**Why not optimistic UI?** When a reply is lost, we don't know if the spend happened, so rolling back could show a wrong balance. I show the expected balance before the user confirms, then the real one from the server.

## Heavier use

**What works well now**

- You can run more than one copy of the API, because the lock and the unique key are in the database.
- History uses a cursor (`id` less than the last one seen) instead of `OFFSET`, so old pages don't get slower.

**What gets slow first**

- **Many writes for one user.** They wait for the same row, and each waiting request holds a database connection. In a local test, 100 spends at once for one user made some dashboard requests for another user fail. Reads now wait up to 10 seconds for a connection, like writes, and there is a test for it. They don't fail in that test anymore, but they can still be slow. The next step is a separate connection pool for reads and a limit on waiting requests per user.
- **Adding up the history on every dashboard load.** This is fine for now, but it grows with the number of transactions. Later I would store running totals and move the full check to a scheduled job with alerts.

## With more time

- Login, and permissions for who can grant tokens. This must come before any real use.
- Holds: reserve tokens before an AI job starts, then charge the real amount when it ends.
- Live updates across more than one copy of the API.
- Automated tests for the UI. The current tests cover the API and the database.
- 64-bit IDs, rate limits, monitoring and backups.
