import { ConflictException, NotFoundException } from "@nestjs/common";
import { PrismaClient, Kind } from "@prisma/client";
import { z } from "zod";
const MAX = 1_000_000_000;
export const command = z.strictObject({
  key: z.uuid().transform((k) => k.toLowerCase()),
  kind: z.enum(Kind),
  amount: z.number().int().positive().max(MAX),
  note: z
    .string()
    .trim()
    .max(100)
    .refine((n) => !n.includes("\0"))
    .default(""),
});
export function post(
  db: PrismaClient,
  accountId: string,
  input: z.infer<typeof command>,
) {
  return db.$transaction(
    async (tx) => {
      // Always lock first. A waiting duplicate then sees the committed receipt.
      const [account] = await tx.$queryRaw<
        { balance: number }[]
      >`SELECT balance FROM "Account" WHERE id=${accountId} FOR UPDATE`;
      if (!account) throw new NotFoundException("Account not found");
      const prior = await tx.entry.findUnique({
        where: { accountId_key: { accountId, key: input.key } },
      });
      if (prior) {
        if (
          prior.amount !== input.amount ||
          prior.kind !== input.kind ||
          prior.note !== input.note
        )
          throw new ConflictException(
            "Request key already used for different details",
          );
        return prior;
      }
      const next =
        account.balance +
        (input.kind === "GRANT" ? input.amount : -input.amount);
      const outcome =
        next < 0 ? "INSUFFICIENT" : next > MAX ? "LIMIT" : "POSTED";
      if (outcome === "POSTED")
        await tx.account.update({
          where: { id: accountId },
          data: { balance: next },
        });
      // Return declines normally so their receipts commit too.
      return tx.entry.create({
        data: {
          accountId,
          ...input,
          outcome,
          balanceAfter: outcome === "POSTED" ? next : account.balance,
          createdAt: new Date(),
        },
      });
    },
    // A burst can queue behind the connection pool before any row is locked.
    { isolationLevel: "ReadCommitted", maxWait: 10_000, timeout: 10_000 },
  );
}

export function dashboard(
  db: PrismaClient,
  id: string,
  kind?: Kind,
  before?: number,
) {
  return db.$transaction(
    async (tx) => {
      const account = await tx.account.findUnique({ where: { id } });
      if (!account) throw new NotFoundException("Account not found");
      const where = { accountId: id, outcome: "POSTED" as const };
      const groups = await tx.entry.groupBy({
        by: ["kind"],
        where,
        _sum: { amount: true },
      });
      const total = (k: Kind) =>
        groups.find((g) => g.kind === k)?._sum.amount ?? 0;
      const granted = total("GRANT"),
        spent = total("SPEND");
      const rows = await tx.entry.findMany({
        where: { ...where, kind, id: { lt: before } },
        orderBy: { id: "desc" },
        take: 9,
        omit: { key: true },
      });
      return {
        ...account,
        granted,
        spent,
        verified: granted - spent === account.balance,
        entries: rows.slice(0, 8),
        next: rows.length > 8 ? rows[7].id : null,
      };
    },
    // shortcut: reads share the pool with blocked writers, so they wait rather
    // than fail. Give reads their own pool if that wait becomes noticeable.
    { isolationLevel: "RepeatableRead", maxWait: 10_000 },
  );
}
