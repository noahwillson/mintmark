import { Kind } from "@prisma/client";
import { z } from "zod";

export const MAX_TOKENS = 1_000_000_000;

export const entrySchema = z.strictObject({
  key: z.uuid().transform((k) => k.toLowerCase()),
  kind: z.enum(Kind),
  amount: z.number().int().positive().max(MAX_TOKENS),
  note: z
    .string()
    .trim()
    .max(100)
    .refine((n) => !n.includes("\0"))
    .default(""),
});
export type EntryInput = z.infer<typeof entrySchema>;

export const historySchema = z.strictObject({
  kind: z.enum(Kind).optional(),
  before: z.coerce.number().int().positive().max(2147483647).optional(),
});
export type HistoryQuery = z.infer<typeof historySchema>;
