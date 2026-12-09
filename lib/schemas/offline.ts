import { z } from "zod";
import "@/lib/zod-config";

/** Server-side check of `OpMeta` (lib/offline-queue.ts). Kept out of the client queue module so zod stays off the client. */
export const opMetaSchema = z
  .object({
    id: z.uuid().optional(),
    at: z.iso.datetime({ offset: true }).optional(),
    replay: z.boolean().optional(),
  })
  .strict();
