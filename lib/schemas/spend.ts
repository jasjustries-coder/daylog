import { z } from "zod";
import "@/lib/zod-config";
import { isTime24 } from "@/lib/meals";
import { MAX_SPEND_PAISE } from "@/lib/spend";

/** Zod schemas for spends (FR-SPEND-1), shared by the spend sheet (client) and services (server). */

const amountPaise = z
  .number({ error: "Enter an amount" })
  .int("Use at most two decimals")
  .positive("Enter an amount above ₹0")
  .max(MAX_SPEND_PAISE, "Keep it under ₹1 crore");

const note = z
  .string()
  .trim()
  .max(500, "Keep the note under 500 characters")
  .nullish()
  .transform((v) => (v ? v : null));

const time = z.string().trim().refine(isTime24, "Use 24-hour time, like 13:30");

export const createSpendSchema = z.object({
  amount_paise: amountPaise,
  category_id: z
    .uuid()
    .nullish()
    .transform((v) => v ?? null),
  note,
  /** Local HH:MM on the day; default: now. */
  time: time.optional(),
});
export type CreateSpendInput = z.input<typeof createSpendSchema>;

export const updateSpendSchema = z.object({
  amount_paise: amountPaise,
  category_id: z
    .uuid()
    .nullish()
    .transform((v) => v ?? null),
  note,
  time,
});
export type UpdateSpendInput = z.input<typeof updateSpendSchema>;
