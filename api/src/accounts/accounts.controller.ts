import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  UnprocessableEntityException,
} from "@nestjs/common";
import { entrySchema, historySchema } from "./accounts.schemas";
import { AccountsService } from "./accounts.service";

@Controller("api/accounts")
export class AccountsController {
  // Explicit @Inject: tsx (used by pnpm dev) does not emit constructor types.
  constructor(
    @Inject(AccountsService) private readonly accounts: AccountsService,
  ) {}

  @Get()
  findAll() {
    return this.accounts.findAll();
  }

  @Get(":id")
  getDashboard(@Param("id") id: string, @Query() query: unknown) {
    const parsed = historySchema.safeParse(query);
    if (!parsed.success)
      throw new BadRequestException(
        "We couldn't load that part of the history. Go back to the first page and try again.",
      );
    return this.accounts.getDashboard(id, parsed.data);
  }

  @Post(":id/entries")
  @HttpCode(200)
  async createEntry(@Param("id") id: string, @Body() body: unknown) {
    const parsed = entrySchema.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException(parsed.error.issues[0].message);
    const receipt = await this.accounts.createEntry(id, parsed.data);
    if (receipt.outcome !== "POSTED")
      throw new UnprocessableEntityException({
        message:
          receipt.outcome === "INSUFFICIENT"
            ? "Not enough tokens for this spend. Nothing was charged."
            : "This grant would take the balance over 1,000,000,000 tokens. Nothing was added.",
        receipt,
      });
    return receipt;
  }
}
