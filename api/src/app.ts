import "reflect-metadata";
import {
  Body,
  Controller,
  Get,
  Post,
  Module,
  Param,
  Query,
  Inject,
  BadRequestException,
  UnprocessableEntityException,
  HttpCode,
} from "@nestjs/common";
import { PrismaClient, Kind } from "@prisma/client";
import { z } from "zod";
import { command, dashboard, post } from "./ledger";
export class Database extends PrismaClient {
  async onModuleDestroy() {
    await this.$disconnect();
  }
}
@Controller("api/accounts")
class Accounts {
  constructor(@Inject(Database) private db: Database) {}
  @Get() list() {
    return this.db.account.findMany({
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    });
  }
  @Get(":id") read(@Param("id") id: string, @Query() query: unknown) {
    const result = z
      .strictObject({
        kind: z.enum(Kind).optional(),
        before: z.coerce.number().int().positive().max(2147483647).optional(),
      })
      .safeParse(query);
    if (!result.success)
      throw new BadRequestException("Invalid history filter");
    return dashboard(this.db, id, result.data.kind, result.data.before);
  }
  @Post(":id/entries")
  @HttpCode(200)
  async write(@Param("id") id: string, @Body() body: unknown) {
    const parsed = command.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException(
        "Use a UUID, GRANT or SPEND, a whole amount from 1 to 1,000,000,000 and an optional note up to 100 characters.",
      );
    const receipt = await post(this.db, id, parsed.data);
    if (receipt.outcome !== "POSTED")
      throw new UnprocessableEntityException({
        message:
          receipt.outcome === "INSUFFICIENT"
            ? "Insufficient tokens."
            : "Balance limit exceeded.",
        receipt,
      });
    return receipt;
  }
}
@Module({ controllers: [Accounts], providers: [Database] })
export class AppModule {}
