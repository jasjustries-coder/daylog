import { expect, test, type Page } from "@playwright/test";
import { E2E_BASE_URL } from "./local-env";

/** FR-AGT-1/2/3/5/6/7: token in Settings, REST and MCP with fetch, read-only 403, undo, revoke. */

async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `horizontal overflow on ${page.url()}`).toBeLessThanOrEqual(0);
}

async function createToken(page: Page, name: string, scope: "Read only" | "Read & write"): Promise<string> {
  await page.goto("/settings/agents");
  await page.getByRole("button", { name: "New token" }).click();
  await page.getByLabel("Name").fill(name);
  await page.getByRole("radio", { name: new RegExp(`^${scope.replace("&", "\\&")}`) }).check();
  await page.getByRole("button", { name: "Create token" }).click();
  const token = (await page.getByTestId("new-token").textContent())?.trim() ?? "";
  expect(token).toMatch(/^dl_[A-Za-z0-9_-]{43}$/);
  await expect(page.getByText(/claude mcp add --transport http daylog/)).toBeVisible();
  await expectNoHorizontalScroll(page);
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("list", { name: "Tokens" }).getByText(name)).toBeVisible();
  return token;
}

function rest(token: string | null, tool: string, body: unknown) {
  return fetch(`${E2E_BASE_URL}/api/v1/${tool}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

let rpcId = 0;
async function mcp(token: string, method: string, params: Record<string, unknown> = {}) {
  const res = await fetch(`${E2E_BASE_URL}/api/mcp`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2025-06-18",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
  });
  expect(res.status, `${method} status`).toBe(200);
  return (await res.json()) as { result?: Record<string, unknown>; error?: unknown };
}

test("agent token: REST and MCP calls, read-only 403, undo in Agent activity, revoke", async ({ page }, info) => {
  test.slow();
  const stamp = `${info.project.name} ${Date.now()}`;
  const writeName = `E2E agent ${stamp}`;
  const token = await createToken(page, writeName, "Read & write");

  // Public spec, bearer-only API.
  const spec = await (await fetch(`${E2E_BASE_URL}/api/v1/openapi.json`)).json();
  expect(spec.openapi).toBe("3.1.0");
  expect(Object.keys(spec.paths)).toEqual(expect.arrayContaining(["/add_task", "/log_meal", "/get_day"]));
  expect((await rest(null, "add_task", { title: "x" })).status).toBe(401);
  expect((await rest("dl_" + "x".repeat(43), "add_task", { title: "x" })).status).toBe(401);
  expect((await rest(token, "add_task", "x".repeat(1024 * 1024 + 10))).status).toBe(413);

  // REST write (FR-AGT-3).
  const restTitle = `REST task ${stamp}`;
  const created = await rest(token, "add_task", { title: restTitle, est_minutes: 15 });
  expect(created.status).toBe(200);
  expect(created.headers.get("ratelimit-limit")).toBe("60");
  const createdBody = await created.json();
  expect(createdBody).toMatchObject({ ok: true, data: { task: { title: restTitle } } });
  expect(await (await rest(token, "add_task", { title: "" })).json()).toMatchObject({ ok: false });

  // MCP: initialize, tools/list, a write (FR-AGT-2).
  const init = await mcp(token, "initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "daylog-e2e", version: "1.0.0" },
  });
  expect(init.result).toMatchObject({ serverInfo: { name: "daylog" }, capabilities: { tools: {} } });
  const list = await mcp(token, "tools/list");
  const tools = (list.result?.tools ?? []) as { name: string; inputSchema: { type: string } }[];
  expect(tools.map((t) => t.name)).toEqual(expect.arrayContaining(["get_day", "log_meal", "add_task"]));
  expect(tools.every((t) => t.inputSchema.type === "object")).toBe(true);
  const mcpTitle = `MCP task ${stamp}`;
  const call = await mcp(token, "tools/call", { name: "add_task", arguments: { title: mcpTitle } });
  expect(call.result?.isError ?? false).toBe(false);
  const payload = JSON.parse((call.result?.content as { text: string }[])[0]!.text);
  expect(payload.task.title).toBe(mcpTitle);

  const titles = async () => {
    const day = await (await rest(token, "get_day", {})).json();
    return (day.data.tasks as { title: string }[]).map((t) => t.title);
  };
  expect(await titles()).toEqual(expect.arrayContaining([restTitle, mcpTitle]));

  // Read-only token: reads work, writes are 403 over REST and a tool error over MCP (FR-AGT-5).
  const readToken = await createToken(page, `E2E reader ${stamp}`, "Read only");
  expect((await rest(readToken, "get_day", {})).status).toBe(200);
  const denied = await rest(readToken, "add_task", { title: "nope" });
  expect(denied.status).toBe(403);
  expect((await denied.json()).error).toMatch(/read-only/);
  const deniedMcp = await mcp(readToken, "tools/call", { name: "add_task", arguments: { title: "nope" } });
  expect(deniedMcp.result?.isError).toBe(true);

  // Agent activity lists both writes; undo the MCP one (FR-AGT-6).
  await page.goto("/settings/agent-activity");
  const rows = page.getByRole("list", { name: "Agent activity" }).locator('li[data-tool="add_task"]', {
    hasText: writeName,
  });
  await expect(rows).toHaveCount(2);
  await expectNoHorizontalScroll(page);
  await rows.first().getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("Undone", { exact: true }).first()).toBeVisible();
  await expect(rows.first().getByRole("button", { name: "Undo" })).toHaveCount(0);
  await expect.poll(titles).not.toContain(mcpTitle);
  expect(await titles()).toContain(restTitle);

  // Revoke: the token stops working at once (FR-AGT-1).
  await page.goto("/settings/agents");
  const item = page.getByRole("list", { name: "Tokens" }).getByRole("listitem").filter({ hasText: writeName });
  await item.getByRole("button", { name: "Revoke" }).click();
  await item.getByRole("button", { name: "Tap again to revoke" }).click();
  await expect(item.getByText("Revoked")).toBeVisible();
  await expect.poll(async () => (await rest(token, "get_day", {})).status).toBe(401);
});

test("agent tools: search, get_insights, set_tracker_value with undo (FR-AGT-2/3)", async ({ page }, info) => {
  test.slow();
  const stamp = `${info.project.name} ${Date.now()}`;
  const writeName = `E2E tools ${stamp}`;
  const token = await createToken(page, writeName, "Read & write");

  // A number tracker to log against, created in Settings like the owner would.
  const tracker = `Water ${stamp}`;
  await page.goto("/settings/trackers");
  await page.getByRole("button", { name: "Add tracker" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name").fill(tracker);
  await dialog.getByLabel("Type").selectOption("number");
  await dialog.getByLabel("Unit (optional)").fill("L");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: tracker })).toBeVisible();

  // search over REST finds a task written by the agent, with the match in **bold**.
  const word = `zq${Date.now().toString(36)}${info.project.name.replace(/\W/g, "").toLowerCase()}`;
  expect((await rest(token, "add_task", { title: `Agent search ${word}` })).status).toBe(200);
  const found = await (await rest(token, "search", { query: word })).json();
  expect(found.ok).toBe(true);
  expect(found.data.hits).toEqual([expect.objectContaining({ kind: "task", snippet: expect.stringContaining("**") })]);

  // search_foods over REST: Open Food Facts results (local fixture server) with basis and units (FR-FOOD-5).
  const foods = await (await rest(token, "search_foods", { query: word })).json();
  expect(foods).toMatchObject({ ok: true, data: { query: word, barcode: false, off_error: null } });
  expect(foods.data.results).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ source: "openfoodfacts", name: `${word} Rolled Oats (Daylog Mills)`, basis: "100g" }),
      expect.objectContaining({ source: "openfoodfacts", basis: "serving", barcode: expect.stringMatching(/^\d+$/) }),
    ]),
  );

  // list_trackers tells the date; get_insights over MCP for that day.
  const listed = await (await rest(token, "list_trackers", {})).json();
  const date = listed.data.date as string;
  expect(listed.data.trackers).toEqual(
    expect.arrayContaining([expect.objectContaining({ name: tracker, value: null })]),
  );
  const insights = await mcp(token, "tools/call", { name: "get_insights", arguments: { from: date, to: date } });
  expect(insights.result?.isError ?? false).toBe(false);
  const numbers = JSON.parse((insights.result?.content as { text: string }[])[0]!.text);
  expect(numbers.insights.days).toEqual([expect.objectContaining({ date })]);

  // set_tracker_value over MCP, then undo it in Agent activity.
  const set = await mcp(token, "tools/call", { name: "set_tracker_value", arguments: { tracker, value: 2.5 } });
  expect(set.result?.isError ?? false).toBe(false);
  const trackerValue = async () => {
    const res = await (await rest(token, "list_trackers", { date })).json();
    return (res.data.trackers as { name: string; value: unknown }[]).find((t) => t.name === tracker)?.value;
  };
  expect(await trackerValue()).toBe(2.5);

  await page.goto("/settings/agent-activity");
  const row = page
    .getByRole("list", { name: "Agent activity" })
    .locator('li[data-tool="set_tracker_value"]', { hasText: writeName });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("1 tracker value");
  await expectNoHorizontalScroll(page);
  await row.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("Undone", { exact: true }).first()).toBeVisible();
  await expect.poll(trackerValue).toBeNull();

  // log_spend over MCP (FR-SPEND-4): ₹ in, shows in list_spends and get_day, then undo it in Agent activity.
  const spendNote = `Agent spend ${word}`;
  const spent = await mcp(token, "tools/call", {
    name: "log_spend",
    arguments: { amount: 249.5, category: "travel", note: spendNote },
  });
  expect(spent.result?.isError ?? false).toBe(false);
  const spend = JSON.parse((spent.result?.content as { text: string }[])[0]!.text).spend;
  expect(spend).toMatchObject({ amount: 249.5, amount_display: "₹249.50", note: spendNote });
  const spendNotes = async () => {
    const res = await (await rest(token, "list_spends", { from: date, to: date })).json();
    return (res.data.spends as { note: string | null; amount: number; category: string }[]).filter(
      (s) => s.note === spendNote,
    );
  };
  expect(await spendNotes()).toEqual([expect.objectContaining({ amount: 249.5, category: "Travel" })]);
  const dayView = await (await rest(token, "get_day", { date })).json();
  expect(dayView.data.spends).toEqual(
    expect.arrayContaining([expect.objectContaining({ amountPaise: 24950, note: spendNote })]),
  );
  await page.goto("/settings/agent-activity");
  const spendRow = page
    .getByRole("list", { name: "Agent activity" })
    .locator('li[data-tool="log_spend"]', { hasText: writeName });
  await expect(spendRow).toContainText("1 spend");
  await spendRow.getByRole("button", { name: "Undo" }).click();
  await expect(spendRow.getByRole("button", { name: "Undo" })).toHaveCount(0);
  await expect.poll(async () => (await spendNotes()).length).toBe(0);

  // Clean up: revoke the token and delete the tracker.
  await page.goto("/settings/agents");
  const item = page.getByRole("list", { name: "Tokens" }).getByRole("listitem").filter({ hasText: writeName });
  await item.getByRole("button", { name: "Revoke" }).click();
  await item.getByRole("button", { name: "Tap again to revoke" }).click();
  await expect(item.getByText("Revoked")).toBeVisible();
  await page.goto("/settings/trackers");
  await page.getByRole("listitem").filter({ hasText: tracker }).getByRole("button", { name: "Delete tracker" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: tracker })).toHaveCount(0);
});
