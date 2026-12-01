import { describe, expect, it } from "vitest";
import { describeAffected, formatDateTime24, toolLabel, undoLabel } from "@/lib/agent/activity";
import {
  MAX_BODY_BYTES,
  RATE_LIMIT_PER_MINUTE,
  rateLimitHeaders,
  rateWindowStart,
  readJsonBody,
  retryAfterSeconds,
} from "@/lib/agent/limits";
import { REDACTED, redactSecrets } from "@/lib/agent/redact";
import {
  displayPrefix,
  generateToken,
  hashToken,
  isTokenFormat,
  parseBearer,
  scopeAllows,
  tokenProblem,
} from "@/lib/agent/tokens";
import { canUndo, parseUndo, restorePatch, undoDeadline, undoSteps, type AuditEntry } from "@/lib/agent/undo";
import { isAgentApiPath } from "@/lib/auth";
import { createTokenSchema } from "@/lib/schemas/agent";

describe("tokens", () => {
  it("generates dl_ + 32 random bytes base64url, unique each time", () => {
    const a = generateToken();
    const b = generateToken();
    expect(a).toMatch(/^dl_[A-Za-z0-9_-]{43}$/);
    expect(isTokenFormat(a)).toBe(true);
    expect(a).not.toBe(b);
    expect(Buffer.from(a.slice(3), "base64url")).toHaveLength(32);
  });

  it("hashes with SHA-256 hex, deterministically", () => {
    expect(hashToken("dl_x")).toBe(hashToken("dl_x"));
    expect(hashToken("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(hashToken(generateToken())).toMatch(/^[0-9a-f]{64}$/);
  });

  it("keeps the first 6 characters for display", () => {
    expect(displayPrefix("dl_abcdefgh")).toBe("dl_abc");
  });

  it("parses only well-formed bearer headers", () => {
    const t = generateToken();
    expect(parseBearer(`Bearer ${t}`)).toBe(t);
    expect(parseBearer(`bearer   ${t} `)).toBe(t);
    expect(parseBearer(null)).toBeNull();
    expect(parseBearer(t)).toBeNull();
    expect(parseBearer("Bearer dl_short")).toBeNull();
    expect(parseBearer(`Basic ${t}`)).toBeNull();
    expect(parseBearer(`Bearer ${t} extra`)).toBeNull();
  });

  it("read tokens call read tools only (FR-AGT-5)", () => {
    expect(scopeAllows("read", "read")).toBe(true);
    expect(scopeAllows("read", "write")).toBe(false);
    expect(scopeAllows("read_write", "read")).toBe(true);
    expect(scopeAllows("read_write", "write")).toBe(true);
  });

  it("reports revoked and expired tokens", () => {
    const now = new Date("2026-12-01T10:00:00Z");
    expect(tokenProblem({ revoked_at: null, expires_at: null }, now)).toBeNull();
    expect(tokenProblem({ revoked_at: "2026-11-30T00:00:00Z", expires_at: null }, now)).toBe("revoked");
    expect(tokenProblem({ revoked_at: null, expires_at: null, deleted_at: "2026-11-30T00:00:00Z" }, now)).toBe(
      "revoked",
    );
    expect(tokenProblem({ revoked_at: null, expires_at: "2026-12-01T10:00:00Z" }, now)).toBe("expired");
    expect(tokenProblem({ revoked_at: null, expires_at: "2026-12-01T10:00:01Z" }, now)).toBeNull();
  });

  it("validates the create form", () => {
    expect(createTokenSchema.parse({ name: " CLI ", scope: "read" })).toEqual({
      name: "CLI",
      scope: "read",
      expires_in_days: null,
    });
    expect(createTokenSchema.safeParse({ name: "x", scope: "admin" }).success).toBe(false);
    expect(createTokenSchema.safeParse({ name: "x", scope: "read", expires_in_days: 3 }).success).toBe(false);
    expect(createTokenSchema.safeParse({ name: "", scope: "read" }).success).toBe(false);
  });
});

describe("redactSecrets", () => {
  it("redacts secret-looking keys at any depth", () => {
    expect(redactSecrets({ token: "x", nested: { api_key: "y", Password: "z", note: "ok" } })).toEqual({
      token: REDACTED,
      nested: { api_key: REDACTED, Password: REDACTED, note: "ok" },
    });
  });

  it("redacts tokens, bearer headers, JWTs and signed-URL tokens inside strings", () => {
    const t = generateToken();
    const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U";
    const out = redactSecrets({
      note: `my token is ${t}`,
      header: `Bearer abc.def`,
      body: `jwt ${jwt}`,
      url: "https://x.test/upload?token=secret123&x=1",
    }) as Record<string, string>;
    expect(out.note).toBe(`my token is ${REDACTED}`);
    expect(out.header).toBe(REDACTED);
    expect(out.body).toBe(`jwt ${REDACTED}`);
    expect(out.url).toBe(`https://x.test/upload?token=${REDACTED}&x=1`);
  });

  it("keeps ordinary values and clips long strings", () => {
    expect(redactSecrets({ kcal: 550, done: true, items: [{ name: "Dal" }], none: null })).toEqual({
      kcal: 550,
      done: true,
      items: [{ name: "Dal" }],
      none: null,
    });
    const long = redactSecrets("a".repeat(5000)) as string;
    expect(long.length).toBeLessThan(2100);
  });
});

describe("limits", () => {
  it("uses fixed one-minute windows", () => {
    expect(rateWindowStart(new Date("2026-12-01T10:15:42.123Z")).toISOString()).toBe("2026-12-01T10:15:00.000Z");
    expect(rateWindowStart(new Date("2026-12-01T10:15:00.000Z")).toISOString()).toBe("2026-12-01T10:15:00.000Z");
  });

  it("computes Retry-After and RateLimit headers", () => {
    const now = new Date("2026-12-01T10:15:42Z");
    const reset = new Date("2026-12-01T10:16:00Z");
    expect(retryAfterSeconds(reset, now)).toBe(18);
    expect(retryAfterSeconds(new Date("2026-12-01T10:15:00Z"), now)).toBe(1);
    expect(rateLimitHeaders({ used: 10, resetAt: reset, now })).toEqual({
      "RateLimit-Limit": String(RATE_LIMIT_PER_MINUTE),
      "RateLimit-Remaining": "50",
      "RateLimit-Reset": "18",
    });
    expect(rateLimitHeaders({ used: 61, resetAt: reset, now })["RateLimit-Remaining"]).toBe("0");
  });

  it("reads JSON bodies up to 1 MB", async () => {
    const req = (body: string, headers: Record<string, string> = {}) =>
      new Request("http://x.test", { method: "POST", body, headers });
    expect(await readJsonBody(req('{"a":1}'))).toEqual({ ok: true, value: { a: 1 } });
    expect(await readJsonBody(req(""))).toEqual({ ok: true, value: {} });
    expect(await readJsonBody(req("{nope"))).toMatchObject({ ok: false, status: 400 });
    expect(await readJsonBody(req("x".repeat(MAX_BODY_BYTES + 1)))).toMatchObject({ ok: false, status: 413 });
    expect(await readJsonBody(req("{}", { "content-length": String(MAX_BODY_BYTES + 10) }))).toMatchObject({
      ok: false,
      status: 413,
    });
  });
});

describe("undo", () => {
  const entries: AuditEntry[] = [
    { table: "days", id: "d1", op: "update", before: { id: "d1", user_id: "u", gym_status: null, score: 50 } },
    { table: "workouts", id: "w1", op: "create" },
    { table: "workout_sets", id: "s1", op: "create" },
  ];

  it("reverses a call last change first", () => {
    const now = new Date("2026-12-01T10:00:00Z");
    expect(undoSteps(entries, now)).toEqual([
      { table: "workout_sets", id: "s1", patch: { deleted_at: now.toISOString() } },
      { table: "workouts", id: "w1", patch: { deleted_at: now.toISOString() } },
      { table: "days", id: "d1", patch: { gym_status: null } },
    ]);
    expect(undoSteps([{ table: "tasks", id: "t1", op: "delete" }])).toEqual([
      { table: "tasks", id: "t1", patch: { deleted_at: null } },
    ]);
  });

  it("never restores identity, bookkeeping, generated or score columns", () => {
    expect(
      restorePatch({
        id: 1,
        user_id: 2,
        created_at: 3,
        updated_at: 4,
        search: 5,
        score: 6,
        title: "a",
        deleted_at: null,
      }),
    ).toEqual({ title: "a", deleted_at: null });
  });

  it("allows 7 days for changes and 30 days for delete-only calls", () => {
    const created = "2026-12-01T00:00:00Z";
    expect(undoDeadline(created, entries).toISOString()).toBe("2026-12-08T00:00:00.000Z");
    expect(undoDeadline(created, [{ table: "tasks", id: "t", op: "delete" }]).toISOString()).toBe(
      "2026-12-31T00:00:00.000Z",
    );
    const row = { created_at: created, undone_at: null, undo: { entries } };
    expect(canUndo(row, new Date("2026-12-07T23:59:00Z"))).toEqual({ ok: true });
    expect(canUndo(row, new Date("2026-12-08T00:01:00Z"))).toMatchObject({ ok: false });
    expect(canUndo({ ...row, undone_at: created }, new Date(created))).toMatchObject({ ok: false });
    expect(canUndo({ ...row, undo: null }, new Date(created))).toMatchObject({ ok: false });
  });

  it("drops malformed entries", () => {
    expect(parseUndo({ entries: [{ table: "tasks", id: "t", op: "drop" }, entries[1]] })).toEqual({
      entries: [entries[1]],
    });
    expect(parseUndo("nope")).toBeNull();
  });
});

describe("activity wording", () => {
  it("summarises affected rows by operation", () => {
    expect(
      describeAffected([
        { table: "meals", op: "create" },
        { table: "meal_items", op: "create" },
        { table: "meal_items", op: "create" },
        { table: "days", op: "update" },
      ]),
    ).toBe("Added 1 meal, 2 meal items · Changed 1 day");
    expect(describeAffected([])).toBe("");
    expect(toolLabel("log_meal")).toBe("Log meal");
    expect(undoLabel([{ op: "delete" }])).toBe("Restore");
    expect(undoLabel([{ op: "create" }, { op: "delete" }])).toBe("Undo");
  });

  it("formats times 24-hour in the owner's time zone", () => {
    expect(formatDateTime24("2026-12-01T08:35:00Z", "Asia/Kolkata")).toBe("1 Dec 2026, 14:05");
    expect(formatDateTime24(null, "Asia/Kolkata")).toBe("—");
  });
});

describe("isAgentApiPath", () => {
  it("matches the REST and MCP routes only", () => {
    expect(isAgentApiPath("/api/v1")).toBe(true);
    expect(isAgentApiPath("/api/v1/get_day")).toBe(true);
    expect(isAgentApiPath("/api/v1/openapi.json")).toBe(true);
    expect(isAgentApiPath("/api/mcp")).toBe(true);
    expect(isAgentApiPath("/api/v10")).toBe(false);
    expect(isAgentApiPath("/api/mcpx")).toBe(false);
    expect(isAgentApiPath("/api/health")).toBe(false);
    expect(isAgentApiPath("/settings/agents")).toBe(false);
  });
});
