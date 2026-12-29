import { Kind } from "@prisma/client";
import { z } from "zod";

export const MAX_TOKENS = 1_000_000_000;

const amountError = "Enter a whole number of tokens from 1 to 1,000,000,000.";
const noteError = "Keep the description to 100 characters or fewer.";

export const entrySchema = z.strictObject({
  key: z
    .uuid("The request key must be a UUID.")
    .transform((k) => k.toLowerCase()),
  kind: z.enum(Kind, "The type must be GRANT or SPEND."),
  amount: z
    .number(amountError)
    .int(amountError)
    .positive(amountError)
    .max(MAX_TOKENS, amountError),
  note: z
    .string(noteError)
    .trim()
    .max(100, noteError)
    .refine(
      (n) => !n.includes("\0"),
      "The description contains a character we can't save.",
    )
    .default(""),
});
export type EntryInput = z.infer<typeof entrySchema>;

export const historySchema = z.strictObject({
  kind: z.enum(Kind).optional(),
  before: z.coerce.number().int().positive().max(2147483647).optional(),
});
export type HistoryQuery = z.infer<typeof historySchema>;
