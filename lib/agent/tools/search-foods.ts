import "server-only";

import { z } from "zod";
import { fail } from "@/lib/services/result";
import { defineTool } from "../registry";

/**
 * TODO(agent-tools): NOT REGISTERED. Wire `search_foods` to the food search service (FR-FOOD-5/6) once that slice is merged: replace the handler
 * with a call to the service, tighten the schema, then add it to `tools/index.ts`.
 */
export const searchFoodsStub = defineTool({
  name: "search_foods",
  title: "Search foods",
  description:
    "Searches My Foods and Open Food Facts (server-side) by name or barcode; values per serving in kcal and grams.",
  scope: "read",
  input: z.object({ query: z.string().trim().min(1).max(100).describe("Food name or barcode.") }),
  example: { query: "greek yogurt" },
  handler: async () => fail("search_foods is not available yet."),
});
