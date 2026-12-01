import "server-only";

import { z } from "zod";
import { fail } from "@/lib/services/result";
import { defineTool } from "../registry";

/**
 * TODO(agent-tools): NOT REGISTERED. Wire `search` to lib/services/search.ts (FR-HIST-3) once that slice is merged: replace the handler
 * with a call to the service, tighten the schema, then add it to `tools/index.ts`.
 */
export const searchStub = defineTool({
  name: "search",
  title: "Search",
  description:
    "Full-text search across notes, reflections, task titles and meals; returns matching dates and snippets.",
  scope: "read",
  input: z.object({ query: z.string().trim().min(1).max(200).describe("Words to look for.") }),
  example: { query: "headache" },
  handler: async () => fail("search is not available yet."),
});
