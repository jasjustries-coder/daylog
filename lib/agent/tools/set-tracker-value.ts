import "server-only";

import { z } from "zod";
import { fail } from "@/lib/services/result";
import { defineTool } from "../registry";

/**
 * TODO(agent-tools): NOT REGISTERED. Wire `set_tracker_value` to the trackers service (FR-HAB-3) once that slice is merged: replace the handler
 * with a call to the service, tighten the schema, then add it to `tools/index.ts`.
 */
export const setTrackerValueStub = defineTool({
  name: "set_tracker_value",
  title: "Set a tracker value",
  description: "Sets a custom tracker's value for a date (number, yes/no, 1–5, text or minutes).",
  scope: "write",
  input: z.object({
    tracker_id: z.uuid(),
    date: z.string().optional(),
    value: z.union([z.number(), z.boolean(), z.string()]),
  }),
  example: { tracker_id: "00000000-0000-4000-8000-000000000000", value: 4 },
  handler: async () => fail("set_tracker_value is not available yet."),
});
