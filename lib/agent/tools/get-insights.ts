import "server-only";

import { z } from "zod";
import { fail } from "@/lib/services/result";
import { defineTool } from "../registry";

/**
 * TODO(agent-tools): NOT REGISTERED. Wire `get_insights` to the analytics services (FR-ANL-*) once that slice is merged: replace the handler
 * with a call to the service, tighten the schema, then add it to `tools/index.ts`.
 */
export const getInsightsStub = defineTool({
  name: "get_insights",
  title: "Get insights",
  description: "Trends and correlations over a date range (score, sleep, calories, gym) from daily_summary.",
  scope: "read",
  input: z.object({ from: z.string().describe("YYYY-MM-DD"), to: z.string().describe("YYYY-MM-DD") }),
  example: { from: "2026-11-01", to: "2026-11-30" },
  handler: async () => fail("get_insights is not available yet."),
});
