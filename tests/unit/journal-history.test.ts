import { describe, expect, it } from "vitest";
import { formatHabitProgress, habitDoneFor, parseHabitTarget } from "@/lib/habits";
import {
  describeFilters,
  EMPTY_FILTERS,
  filtersToParams,
  groupByDate,
  hasAnyFilter,
  hasDayFilters,
  HIGHLIGHT_END as E,
  HIGHLIGHT_START as S,
  parseHistoryFilters,
  splitHighlights,
} from "@/lib/history-filters";
import { reflectionSchema } from "@/lib/schemas/daily";
import { dayEditSchema } from "@/lib/schemas/day-entry";
import { searchSchema, tagLinkSchema, trackerSchema, trackerValueSchema } from "@/lib/schemas/journal";
import { isValidTagName, normalizeTagName, suggestTags } from "@/lib/tags";
import { formatTrackerValue, fromTrackerColumns, toTrackerColumns } from "@/lib/trackers";

const UUID = "00000000-0000-4000-8000-000000000001";

describe("tags", () => {
  it("normalises names", () => {
    expect(normalizeTagName("#Travel")).toBe("travel");
    expect(normalizeTagName("  Deep   Work ")).toBe("deep-work");
    expect(normalizeTagName("##sick!!")).toBe("sick");
    expect(normalizeTagName("--a--b--")).toBe("a-b");
    expect(normalizeTagName("Café_1")).toBe("café_1");
    expect(normalizeTagName("#")).toBe("");
    expect(normalizeTagName("x".repeat(60))).toHaveLength(40);
  });

  it("validates stored names", () => {
    expect(isValidTagName("travel")).toBe(true);
    expect(isValidTagName("Travel")).toBe(false);
    expect(isValidTagName("")).toBe(false);
  });

  it("suggests prefix matches first and skips applied tags", () => {
    const all = [{ name: "travel" }, { name: "time-off" }, { name: "deadline" }, { name: "at-home" }];
    expect(suggestTags(all, "t").map((t) => t.name)).toEqual(["time-off", "travel", "at-home"]);
    expect(suggestTags(all, "#T", ["travel"]).map((t) => t.name)).toEqual(["time-off", "at-home"]);
    expect(suggestTags(all, "", [], 2).map((t) => t.name)).toEqual(["at-home", "deadline"]);
  });

  it("tag link schema normalises and rejects empty names", () => {
    expect(tagLinkSchema.parse({ entityType: "day", entityId: UUID, name: "#Sick Day" }).name).toBe("sick-day");
    expect(tagLinkSchema.safeParse({ entityType: "day", entityId: UUID, name: "!!" }).success).toBe(false);
    expect(tagLinkSchema.safeParse({ entityType: "meal", entityId: UUID, name: "x" }).success).toBe(false);
  });
});

describe("trackers", () => {
  it("maps values to columns by type", () => {
    expect(toTrackerColumns("yes_no", true)).toEqual({
      ok: true,
      columns: { value_num: null, value_bool: true, value_text: null },
    });
    expect(toTrackerColumns("yes_no", "no")).toMatchObject({ ok: true, columns: { value_bool: false } });
    expect(toTrackerColumns("scale_1_5", 4)).toMatchObject({ ok: true, columns: { value_num: 4 } });
    expect(toTrackerColumns("duration", "45")).toMatchObject({ ok: true, columns: { value_num: 45 } });
    expect(toTrackerColumns("number", "2,5")).toMatchObject({ ok: true, columns: { value_num: 2.5 } });
    expect(toTrackerColumns("text", "  felt fine ")).toMatchObject({ ok: true, columns: { value_text: "felt fine" } });
  });

  it("clears on null or empty text", () => {
    expect(toTrackerColumns("number", null)).toEqual({ ok: true, columns: null });
    expect(toTrackerColumns("text", "   ")).toEqual({ ok: true, columns: null });
  });

  it("rejects values that do not fit the type", () => {
    expect(toTrackerColumns("scale_1_5", 6).ok).toBe(false);
    expect(toTrackerColumns("scale_1_5", 2.5).ok).toBe(false);
    expect(toTrackerColumns("duration", -1).ok).toBe(false);
    expect(toTrackerColumns("duration", 1441).ok).toBe(false);
    expect(toTrackerColumns("yes_no", 1).ok).toBe(false);
    expect(toTrackerColumns("number", "abc").ok).toBe(false);
    expect(toTrackerColumns("number", Number.NaN).ok).toBe(false);
    expect(toTrackerColumns("text", 5).ok).toBe(false);
    expect(toTrackerColumns("text", "x".repeat(501)).ok).toBe(false);
  });

  it("reads columns back", () => {
    expect(fromTrackerColumns("yes_no", { value_bool: false })).toBe(false);
    expect(fromTrackerColumns("number", { value_num: 3 })).toBe(3);
    expect(fromTrackerColumns("text", { value_text: "hi" })).toBe("hi");
    expect(fromTrackerColumns("number", null)).toBeNull();
    expect(fromTrackerColumns("number", { value_num: null })).toBeNull();
  });

  it("formats values", () => {
    expect(formatTrackerValue("yes_no", true)).toBe("Yes");
    expect(formatTrackerValue("scale_1_5", 3)).toBe("3/5");
    expect(formatTrackerValue("duration", 45)).toBe("45 min");
    expect(formatTrackerValue("duration", 65)).toBe("1 h 05 min");
    expect(formatTrackerValue("number", 2.5, "L")).toBe("2.5 L");
    expect(formatTrackerValue("number", 2)).toBe("2");
    expect(formatTrackerValue("text", null)).toBe("–");
  });

  it("tracker schema keeps a unit only for numbers", () => {
    expect(trackerSchema.parse({ name: "Water", type: "number", unit: "L" }).unit).toBe("L");
    expect(trackerSchema.parse({ name: "Meditated", type: "yes_no", unit: "x" }).unit).toBeNull();
    expect(trackerSchema.safeParse({ name: "X", type: "weird" }).success).toBe(false);
  });

  it("tracker value input needs exactly one of day id or date", () => {
    expect(trackerValueSchema.safeParse({ trackerId: UUID, dayId: UUID, value: 1 }).success).toBe(true);
    expect(trackerValueSchema.safeParse({ trackerId: UUID, date: "2026-12-01", value: null }).success).toBe(true);
    expect(trackerValueSchema.safeParse({ trackerId: UUID, value: 1 }).success).toBe(false);
    expect(trackerValueSchema.safeParse({ trackerId: UUID, dayId: UUID, date: "2026-12-01", value: 1 }).success).toBe(
      false,
    );
    expect(trackerValueSchema.safeParse({ trackerId: UUID, date: "2026-02-30", value: 1 }).success).toBe(false);
  });
});

describe("habits", () => {
  it("parses numeric targets", () => {
    expect(parseHabitTarget("20 min")).toEqual({ amount: 20, unit: "min" });
    expect(parseHabitTarget("2,5 km")).toEqual({ amount: 2.5, unit: "km" });
    expect(parseHabitTarget("8")).toEqual({ amount: 8, unit: "" });
    expect(parseHabitTarget("No sugar")).toBeNull();
    expect(parseHabitTarget("0 min")).toBeNull();
    expect(parseHabitTarget(null)).toBeNull();
  });

  it("is done when the value reaches the target", () => {
    const t = { amount: 20, unit: "min" };
    expect(habitDoneFor(t, 20)).toBe(true);
    expect(habitDoneFor(t, 25)).toBe(true);
    expect(habitDoneFor(t, 19.9)).toBe(false);
    expect(habitDoneFor(t, null)).toBe(false);
    expect(habitDoneFor(null, 1)).toBe(true);
    expect(habitDoneFor(null, 0)).toBe(false);
  });

  it("formats progress", () => {
    expect(formatHabitProgress({ amount: 20, unit: "min" }, 15)).toBe("15 / 20 min");
    expect(formatHabitProgress({ amount: 8, unit: "" }, null)).toBe("0 / 8");
  });
});

describe("history filters", () => {
  it("parses valid params and drops invalid ones", () => {
    expect(
      parseHistoryFilters({
        q: "  gym  ",
        tag: "#Travel",
        gym: "yes",
        moodMin: "2",
        moodMax: "9",
        from: "2026-11-01",
        to: "2026-13-01",
      }),
    ).toEqual({ q: "gym", tag: "travel", gym: true, moodMin: 2, moodMax: null, from: "2026-11-01", to: null });
    expect(parseHistoryFilters({})).toEqual(EMPTY_FILTERS);
    expect(parseHistoryFilters(new URLSearchParams("gym=no&q="))).toMatchObject({ gym: false, q: null });
    expect(parseHistoryFilters({ q: ["a", "b"] }).q).toBe("a");
  });

  it("swaps reversed ranges", () => {
    const f = parseHistoryFilters({ moodMin: "5", moodMax: "2", from: "2026-11-30", to: "2026-11-01" });
    expect(f).toMatchObject({ moodMin: 2, moodMax: 5, from: "2026-11-01", to: "2026-11-30" });
  });

  it("round-trips through URL params", () => {
    const f = parseHistoryFilters({ q: "x y", tag: "sick", gym: "no", moodMin: "3" });
    const params = filtersToParams(f, { month: "2026-11" });
    expect(params.toString()).toBe("q=x+y&tag=sick&gym=no&moodMin=3&month=2026-11");
    expect(parseHistoryFilters(params)).toEqual(f);
  });

  it("knows which filters are active and describes them", () => {
    expect(hasAnyFilter(EMPTY_FILTERS)).toBe(false);
    expect(hasDayFilters({ ...EMPTY_FILTERS, q: "x" })).toBe(false);
    expect(hasAnyFilter({ ...EMPTY_FILTERS, q: "x" })).toBe(true);
    expect(hasDayFilters({ ...EMPTY_FILTERS, gym: false })).toBe(true);
    expect(describeFilters({ ...EMPTY_FILTERS, tag: "travel", gym: true, moodMin: 3, to: "2026-11-30" })).toEqual([
      "#travel",
      "Gym days",
      "Mood 3–5",
      "start → 2026-11-30",
    ]);
  });

  it("splits highlighted snippets into text runs", () => {
    expect(splitHighlights(`Write ${S}report${E} now`)).toEqual([
      { text: "Write ", hit: false },
      { text: "report", hit: true },
      { text: " now", hit: false },
    ]);
    expect(splitHighlights(`${S}a${E}${S}b${E}`)).toEqual([{ text: "ab", hit: true }]);
    expect(splitHighlights("plain <b>html</b>")).toEqual([{ text: "plain <b>html</b>", hit: false }]);
    expect(splitHighlights(`broken ${S}tail`)).toEqual([{ text: "broken tail", hit: false }]);
    expect(splitHighlights("")).toEqual([]);
  });

  it("groups by date, newest first", () => {
    const groups = groupByDate([
      { date: "2026-11-01", id: 1 },
      { date: "2026-11-03", id: 2 },
      { date: "2026-11-01", id: 3 },
    ]);
    expect(groups.map((g) => [g.date, g.items.map((i) => i.id)])).toEqual([
      ["2026-11-03", [2]],
      ["2026-11-01", [1, 3]],
    ]);
  });

  it("search schema requires text and validates filters", () => {
    expect(searchSchema.safeParse({ q: " " }).success).toBe(false);
    expect(searchSchema.parse({ q: "gym" }).filters).toEqual({});
    expect(searchSchema.safeParse({ q: "gym", filters: { moodMin: 6 } }).success).toBe(false);
    expect(searchSchema.safeParse({ q: "gym", filters: { from: "nope" } }).success).toBe(false);
  });
});

describe("verdicts (FR-JRNL-5)", () => {
  it("are optional in the reflection: omitted verdicts are left unchanged", () => {
    const parsed = reflectionSchema.parse({ reflection_well: "a" });
    expect(parsed).toEqual({ reflection_well: "a", reflection_bad: null, reflection_change: null });
    expect("verdict_worked" in parsed && parsed.verdict_worked !== undefined).toBe(false);
  });

  it("are saved (empty → null) when given", () => {
    expect(reflectionSchema.parse({ verdict_worked: " plan ", verdict_didnt: "" })).toMatchObject({
      verdict_worked: "plan",
      verdict_didnt: null,
    });
  });

  it("are accepted by the Day view edit form", () => {
    const parsed = dayEditSchema.parse({
      verdict_worked: "sleep",
      metrics: { weight_kg: null, sleep_hours: null, sleep_quality: null, steps: null },
    });
    expect(parsed.verdict_worked).toBe("sleep");
  });
});
