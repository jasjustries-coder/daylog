import { z } from "zod";
import "@/lib/zod-config";

/** Settings → Agent access forms (FR-AGT-1). Client-safe. */

export const TOKEN_EXPIRY_DAYS = [7, 30, 90, 365] as const;

export const createTokenSchema = z.object({
  name: z.string().trim().min(1, "Enter a name").max(60, "Keep it under 60 characters"),
  scope: z.enum(["read", "read_write"], { error: "Pick read or read & write" }),
  expires_in_days: z
    .union(TOKEN_EXPIRY_DAYS.map((d) => z.literal(d)) as [z.ZodLiteral<number>, ...z.ZodLiteral<number>[]])
    .nullable()
    .default(null),
});
export type CreateTokenInput = z.input<typeof createTokenSchema>;
