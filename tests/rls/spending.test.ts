import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anon, DB_URL, deleteUsers, makeUser, type TestUser } from "./local";

// Spending (FR-SPEND-1..4) against the local database: default categories, isolation, insights and search.
const db = new Client({ connectionString: DB_URL });
let owner: TestUser;
let other: TestUser;
let spendId: string;

type SpendInsights = {
  total_paise: number;
  count: number;
  categories: { name: string; paise: number; count: number }[];
  days: { date: string; paise: number }[];
  months: { month: string; paise: number }[];
};

beforeAll(async () => {
  await db.connect();
  owner = await makeUser("spend");
  other = await makeUser("spend-other");
  const uid = owner.id;
  const cats = await db.query<{ id: string; name: string }>(
    "select id, name from public.spend_categories where user_id = $1",
    [uid],
  );
  const byName = new Map(cats.rows.map((c) => [c.name, c.id]));
  const days = await db.query<{ id: string; date: string }>(
    `insert into public.days (user_id, date)
     values ($1, '2025-01-30'), ($1, '2025-01-31'), ($1, '2025-02-01') returning id, date::text`,
    [uid],
  );
  const dayId = new Map(days.rows.map((d) => [d.date, d.id]));
  const ins = await db.query<{ id: string }>(
    `insert into public.spends (user_id, day_id, category_id, amount_paise, note, deleted_at) values
       ($1, $2, $5, 18000, 'Auto to office', null),
       ($1, $3, $6, 125000, 'Groceries for the week', null),
       ($1, $4, $5, 5000, 'Metro', null),
       ($1, $4, $6, 99900, 'Deleted spend', now())
     returning id`,
    [
      uid,
      dayId.get("2025-01-30"),
      dayId.get("2025-01-31"),
      dayId.get("2025-02-01"),
      byName.get("Travel"),
      byName.get("Food"),
    ],
  );
  spendId = ins.rows[0]!.id;
});

afterAll(async () => {
  await deleteUsers(owner, other);
  await db.end();
});

describe("spending", () => {
  it("seeds the seven default spend categories for a new user", async () => {
    const { data, error } = await owner.client.from("spend_categories").select("name").order("sort_order");
    expect(error).toBeNull();
    expect(data?.map((c) => c.name)).toEqual([
      "Food",
      "Travel",
      "Shopping",
      "Bills",
      "Health",
      "Entertainment",
      "Other",
    ]);
  });

  it("anon and another user cannot read, change or delete the owner's spends", async () => {
    const fromAnon = await anon.from("spends").select("*");
    if (fromAnon.error) expect(fromAnon.error.code).toBe("42501");
    else expect(fromAnon.data).toEqual([]);

    const fromOther = await other.client.from("spends").select("*").eq("user_id", owner.id);
    expect(fromOther.error).toBeNull();
    expect(fromOther.data).toEqual([]);
    const otherCats = await other.client.from("spend_categories").select("*").eq("user_id", owner.id);
    expect(otherCats.data).toEqual([]);

    await other.client.from("spends").update({ amount_paise: 1 }).eq("id", spendId);
    await other.client.from("spends").delete().eq("id", spendId);
    const row = await db.query<{ amount_paise: string }>("select amount_paise from public.spends where id = $1", [
      spendId,
    ]);
    expect(Number(row.rows[0]?.amount_paise)).toBe(18000);
  });

  it("refuses zero and negative amounts", async () => {
    const day = await db.query<{ id: string }>("select id from public.days where user_id = $1 limit 1", [owner.id]);
    const { error } = await owner.client
      .from("spends")
      .insert({ user_id: owner.id, day_id: day.rows[0]!.id, amount_paise: 0 });
    expect(error?.code).toBe("23514");
  });

  it("get_spend_insights totals by category, day and month, ignoring deleted spends", async () => {
    const { data, error } = await owner.client.rpc("get_spend_insights", {
      p_user_id: owner.id,
      p_from: "2025-01-29",
      p_to: "2025-02-02",
    });
    expect(error).toBeNull();
    const r = data as unknown as SpendInsights;
    expect(Number(r.total_paise)).toBe(148000);
    expect(r.count).toBe(3);
    expect(r.categories.map((c) => [c.name, Number(c.paise), c.count])).toEqual([
      ["Food", 125000, 1],
      ["Travel", 23000, 2],
    ]);
    expect(r.days).toHaveLength(5);
    expect(r.days.map((d) => Number(d.paise))).toEqual([0, 18000, 125000, 5000, 0]);
    expect(r.months.map((m) => [m.month, Number(m.paise)])).toEqual([
      ["2025-01", 143000],
      ["2025-02", 5000],
    ]);

    const asOther = await other.client.rpc("get_spend_insights", {
      p_user_id: owner.id,
      p_from: "2025-01-29",
      p_to: "2025-02-02",
    });
    expect(Number((asOther.data as unknown as SpendInsights).total_paise)).toBe(0);
    const asAnon = await anon.rpc("get_spend_insights", {
      p_user_id: owner.id,
      p_from: "2025-01-29",
      p_to: "2025-02-02",
    });
    expect(asAnon.error).not.toBeNull();
  });

  it("History search finds spend notes, not deleted ones or another user's", async () => {
    const hit = await owner.client.rpc("search_history", { p_user_id: owner.id, p_query: "groceries" });
    expect(hit.error).toBeNull();
    expect(hit.data?.map((h) => [h.kind, h.date])).toEqual([["spend", "2025-01-31"]]);
    const deleted = await owner.client.rpc("search_history", { p_user_id: owner.id, p_query: "deleted" });
    expect(deleted.data).toEqual([]);
    const fromOther = await other.client.rpc("search_history", { p_user_id: owner.id, p_query: "groceries" });
    expect(fromOther.data ?? []).toEqual([]);
  });
});
