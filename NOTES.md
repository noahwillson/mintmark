# Decisions and trade-offs

## What counts as a transaction?

Each user has one account starting at zero. Every grant, including seed credit, goes through the same write path. Amounts are whole tokens from 1 to 1,000,000,000. The same upper bound applies to the resulting balance. This explicit demo limit fits PostgreSQL integers and keeps the arithmetic exact. The API validates inputs with Zod and the migration adds database checks.

Each valid command for an existing account produces a receipt. Only POSTED receipts move money and appear in history. Storing declines alongside successful receipts keeps retries deterministic with a single unique constraint. All balance calculations must therefore filter by outcome. The application only appends entries. A database administrator can still edit them.

## Why PostgreSQL?

An account row provides a shared place for every API instance to coordinate writes. PostgreSQL supports row locks, atomic commits, uniqueness and check constraints. SQLite could serve a local demo but serializes writers across accounts. PostgreSQL costs an extra service to run. Compose makes that setup repeatable. Prisma handles migrations and typed queries, with one parameterized SQL query for the row lock.

## How a write works

1. Validate and normalize the command. Its identity is a UUID scoped to the account.
2. In a READ COMMITTED transaction, lock the account with SELECT FOR UPDATE. A competing writer for that account waits. The next statement sees the previous writer's committed receipt.
3. Replay the receipt for an identical normalized command. Reject changed amount, kind or trimmed note under the same key with 409.
4. Calculate the next balance under the lock. Update only if it falls within bounds. Insert the receipt in the same transaction. An insert failure rolls back the update.
5. Translate a decline to 422 after commit. Throwing inside the transaction would discard the decline and a retry after a grant could succeed.

A conditional UPDATE could enforce sufficient funds in one statement. Locking first makes replay and decline handling straightforward at the cost of extra queries. Every writer must follow the same protocol.

The client stores the command in session storage before sending it. After a timeout, retry uses that command even if the refreshed balance has changed. A replay returns the original balanceAfter, so the dashboard refetches current state. A new UUID represents a new operation. Closing the tab can lose an unresolved key. A production integration should tie it to a durable upstream operation ID.

## Reconciliation and heavier use

The optional extra is reconciliation. One REPEATABLE READ snapshot covers the stored balance, totals and visible history. A filter or cursor only changes the rows. Verified means the net posted amount matches the account balance. It cannot detect offsetting errors. A mismatch is reported without automatically changing either record.

History uses descending entry IDs and a cursor. The query reads one extra row to detect another page. Summing an account's entire history for every dashboard request is the main read cost. At scale, maintain incremental totals and schedule independent reconciliation against the full ledger with alerts and a last-checked timestamp. Measure contention on popular accounts, bound waiting requests, and retry transient failures with the same key. Independent accounts can progress concurrently within the connection pool.

Before real use, add authentication, authorization for grants and account reads, rate limits, audit identities, restricted database permissions, monitoring and backups. Plan for 64-bit IDs and decimal-string serialization of large totals. Keep receipts for the promised retry window and prevent older keys from silently becoming valid again. For metered AI calls, reserve a maximum before starting work and settle actual usage in a separate idempotent transaction. Avoid holding a database lock during an external call.

## Failure handling under contention

A 100-request burst produced one unexpected HTTP result in a local run even though only ten spends cleared. Pool wait time was a likely cause. The write transaction now allows up to ten seconds to acquire a connection and a separate ten seconds to complete. These are demo settings. A browser may reach its 15-second timeout first. The dialog then retains the command for a safe retry, even if dismissed and reopened in the same tab. At sustained load, instrument both wait times and apply backpressure before tuning them further.
