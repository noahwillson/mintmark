import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
} from "@nestjs/common";
import { Kind } from "@prisma/client";
import { auditTime, filter, map, Subject } from "rxjs";
import { PrismaService } from "../prisma/prisma.service";
import {
  type EntryInput,
  type HistoryQuery,
  MAX_TOKENS,
} from "./accounts.schemas";

@Injectable()
export class AccountsService implements OnModuleDestroy {
  // shortcut: reaches only tabs connected to this process. Use PostgreSQL
  // LISTEN/NOTIFY when running more than one copy of the API.
  private readonly changed = new Subject<string>();

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  // Ends open event streams, which would otherwise block shutdown.
  onModuleDestroy() {
    this.changed.complete();
  }

  // Says that something changed, not what. Bursts become one message.
  changes(accountId: string) {
    return this.changed.pipe(
      filter((id) => id === accountId),
      auditTime(200),
      map(() => ({ data: "changed" })),
    );
  }

  findAll() {
    return this.prisma.account.findMany({
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    });
  }

  async createEntry(accountId: string, input: EntryInput) {
    const receipt = await this.prisma.$transaction(
      async (tx) => {
        // Always lock first. A waiting duplicate then sees the committed receipt.
        const [account] = await tx.$queryRaw<
          { balance: number }[]
        >`SELECT balance FROM "Account" WHERE id=${accountId} FOR UPDATE`;
        if (!account)
          throw new NotFoundException("We couldn't find this user.");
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
              "This request was already sent with different details. Nothing changed. Please start a new one.",
            );
          return prior;
        }
        const next =
          account.balance +
          (input.kind === "GRANT" ? input.amount : -input.amount);
        const outcome =
          next < 0 ? "INSUFFICIENT" : next > MAX_TOKENS ? "LIMIT" : "POSTED";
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
    // Only after commit, so a tab that refetches always sees the new balance.
    if (receipt.outcome === "POSTED") this.changed.next(accountId);
    return receipt;
  }

  getDashboard(id: string, { kind, before }: HistoryQuery) {
    return this.prisma.$transaction(
      async (tx) => {
        const account = await tx.account.findUnique({ where: { id } });
        if (!account)
          throw new NotFoundException("We couldn't find this user.");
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
}
