import { describe, expect, it } from "vitest";
import {
  buildGeminiRequest,
  dailyLimit,
  DEFAULT_DAILY_LIMIT,
  formatPortion,
  geminiUrl,
  gramsIn,
  isUnreadable,
  itemNameFor,
  matchMyFood,
  messageForStatus,
  normalizeFoodName,
  parseGeminiResponse,
  parsePortionHint,
  PHOTO_AI_PROMPT,
  PORTION_UNITS,
  portionHintSchema,
  scaleFood,
  toReviewList,
  usageDay,
  type PhotoSuggestion,
} from "@/lib/photo-ai";

const answer = (text: string) => ({ candidates: [{ content: { role: "model", parts: [{ text }] } }] });

const item = (over: Partial<PhotoSuggestion> = {}): PhotoSuggestion => ({
  name: "Dal",
  portion: "1 katori",
  kcal: 150,
  protein_g: 9,
  carbs_g: 20,
  fat_g: 4,
  confidence: 0.8,
  ...over,
});

describe("Gemini request", () => {
  it("sends the prompt, the inline image and asks for JSON", () => {
    const body = buildGeminiRequest({ base64: "AAAA", mimeType: "image/webp" });
    const parts = body.contents[0]!.parts;
    expect(parts[0]).toHaveProperty("text");
    expect((parts[0] as { text: string }).text).toMatch(/roti/);
    expect(parts[1]).toEqual({ inlineData: { mimeType: "image/webp", data: "AAAA" } });
    expect(body.generationConfig.responseMimeType).toBe("application/json");
  });

  it("adds a portion hint to the prompt as the whole plate, with Indian units", () => {
    const text = (hint?: Parameters<typeof buildGeminiRequest>[1]) =>
      (buildGeminiRequest({ base64: "AAAA", mimeType: "image/webp" }, hint).contents[0]!.parts[0] as { text: string })
        .text;
    expect(text()).toBe(PHOTO_AI_PROMPT);
    expect(text(null)).toBe(PHOTO_AI_PROMPT);
    const hinted = text({ amount: 60, unit: "g" });
    expect(hinted.startsWith(PHOTO_AI_PROMPT)).toBe(true);
    expect(hinted).toContain("The whole plate is 60 g.");
    expect(hinted).toContain("exactly this amount");
    expect(hinted).toContain("1 katori ≈ 150 ml, 1 cup ≈ 240 ml, 1 tbsp ≈ 15 ml");
    expect(text({ amount: 1.5, unit: "katori" })).toContain("The whole plate is 1.5 katoris.");
    expect(text({ amount: 1, unit: "plate" })).toContain("The whole plate is 1 plate.");
  });

  it("formats portions with plurals", () => {
    expect(formatPortion({ amount: 60, unit: "g" })).toBe("60 g");
    expect(formatPortion({ amount: 1, unit: "piece" })).toBe("1 piece");
    expect(formatPortion({ amount: 2, unit: "piece" })).toBe("2 pieces");
    expect(formatPortion({ amount: 0.5, unit: "cup" })).toBe("0.5 cups");
    expect(formatPortion({ amount: 2, unit: "tbsp" })).toBe("2 tbsp");
  });

  it("builds the generateContent URL from a configurable base", () => {
    expect(geminiUrl("https://generativelanguage.googleapis.com/", "gemini-3.5-flash-lite")).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent",
    );
    expect(geminiUrl("http://127.0.0.1:4112", "m")).toBe("http://127.0.0.1:4112/v1beta/models/m:generateContent");
  });
});

describe("parseGeminiResponse", () => {
  it("reads items, rounds values and keeps nulls", () => {
    const r = parseGeminiResponse(
      answer(
        JSON.stringify({
          items: [
            {
              name: " Roti ",
              portion: "2 pieces",
              kcal: 240.4,
              protein_g: 7.26,
              carbs_g: 44,
              fat_g: null,
              confidence: 0.9,
            },
            { name: "Dal", kcal: "150", protein_g: "9", confidence: 0.7 },
          ],
        }),
      ),
    );
    expect(r).toEqual({
      ok: true,
      items: [
        { name: "Roti", portion: "2 pieces", kcal: 240, protein_g: 7.3, carbs_g: 44, fat_g: null, confidence: 0.9 },
        { name: "Dal", portion: null, kcal: 150, protein_g: 9, carbs_g: null, fat_g: null, confidence: 0.7 },
      ],
    });
  });

  it("accepts a fenced answer or a bare array, and drops invalid items", () => {
    const fenced = parseGeminiResponse(answer('```json\n{"items":[{"name":"Rice","kcal":200,"protein_g":4}]}\n```'));
    expect(fenced.ok && fenced.items.map((i) => i.name)).toEqual(["Rice"]);
    const bare = parseGeminiResponse(
      answer(
        '[{"name":"Curd","kcal":60,"protein_g":3},{"name":"","kcal":1,"protein_g":1},{"name":"X","kcal":-5,"protein_g":1}]',
      ),
    );
    expect(bare.ok && bare.items.map((i) => i.name)).toEqual(["Curd"]);
    // Missing confidence defaults to 0.5.
    expect(bare.ok && bare.items[0]!.confidence).toBe(0.5);
  });

  it("rejects missing, empty or non-JSON answers", () => {
    expect(parseGeminiResponse(null)).toEqual({ ok: false });
    expect(parseGeminiResponse({ candidates: [] })).toEqual({ ok: false });
    expect(parseGeminiResponse(answer("I see a plate of food"))).toEqual({ ok: false });
    expect(parseGeminiResponse(answer('{"foods":[]}'))).toEqual({ ok: false });
    expect(parseGeminiResponse(answer('{"items":[]}'))).toEqual({ ok: true, items: [] });
  });

  it("caps the list at 12 items", () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ name: `Item ${i}`, kcal: 10, protein_g: 1 }));
    const r = parseGeminiResponse(answer(JSON.stringify({ items: many })));
    expect(r.ok && r.items).toHaveLength(12);
  });
});

describe("My Foods matching", () => {
  const foods = [
    { id: "a", name: "Dal tadka", kcal: 180, protein_g: 10, carbs_g: 22, fat_g: 6, serving_desc: "1 katori" },
    { id: "b", name: "Roti", kcal: 120, protein_g: 3.5, carbs_g: 22, fat_g: 2, serving_desc: "1 roti" },
    { id: "c", name: "Rotis with ghee", kcal: 160, protein_g: 3.5, carbs_g: 22, fat_g: 6, serving_desc: null },
    { id: "d", name: "Jeera rice", kcal: 210, protein_g: 4, carbs_g: 40, fat_g: 4, serving_desc: "1 cup" },
  ];

  it("normalizes case, punctuation, brackets and plurals", () => {
    expect(normalizeFoodName("Rotis (2)")).toBe("roti");
    expect(normalizeFoodName("Dal-Tadka!")).toBe("dal tadka");
    expect(normalizeFoodName("Glass")).toBe("glass");
  });

  it("matches only the same name, never a partial one", () => {
    expect(matchMyFood("roti", foods)?.id).toBe("b");
    expect(matchMyFood("Rotis", foods)?.id).toBe("b");
    expect(matchMyFood("Dal", foods)).toBeNull();
    expect(matchMyFood("Dal Tadka", foods)?.id).toBe("a");
    expect(
      matchMyFood("chicken", [
        ...foods,
        { id: "e", name: "Chicken biryani", kcal: 650, protein_g: 30, carbs_g: 80, fat_g: 22 },
      ]),
    ).toBeNull();
    expect(matchMyFood("Jeera Rice", foods)?.id).toBe("d");
    expect(matchMyFood("Paneer butter masala", foods)).toBeNull();
    expect(matchMyFood("   ", foods)).toBeNull();
  });

  it("uses My Foods values when matched and unticks unsure items", () => {
    const list = toReviewList([item({ name: "Dal tadka" }), item({ name: "Mystery curry", confidence: 0.3 })], foods);
    expect(list[0]).toMatchObject({ food_id: "a", name: "Dal tadka", kcal: 180, portion: "1 katori", selected: true });
    expect(list[1]).toMatchObject({ food_id: null, name: "Mystery curry", kcal: 150, selected: false });
  });

  it("names a custom item with its portion, within 80 characters", () => {
    expect(itemNameFor({ name: "Dal", portion: "1 katori" })).toBe("Dal (1 katori)");
    expect(itemNameFor({ name: "Dal tadka", portion: "1 katori", food_id: "a" })).toBe("Dal tadka");
    expect(itemNameFor({ name: "x".repeat(75), portion: "2 bowls" })).toBe("x".repeat(75));
  });

  it("with a portion hint, keeps the estimate unless a gram hint meets a gram serving, then scales", () => {
    const withGrams = [
      ...foods,
      { id: "e", name: "Chicken breast", kcal: 165, protein_g: 31, carbs_g: 0, fat_g: 3.6, serving_desc: "100 g" },
      { id: "f", name: "Paneer", kcal: 330, protein_g: 22, carbs_g: null, fat_g: 26, serving_desc: "1 bowl (125 g)" },
    ];
    const chicken = item({ name: "Chicken breasts", portion: "1 breast", kcal: 220, protein_g: 46 });

    // One item, 60 g: My Foods 100 g values × 0.6; the portion is the hint; saved as a custom item.
    const [scaled] = toReviewList([chicken], withGrams, { amount: 60, unit: "g" });
    expect(scaled).toMatchObject({
      name: "Chicken breast",
      portion: "60 g",
      kcal: 99,
      protein_g: 18.6,
      carbs_g: 0,
      fat_g: 2.2,
      food_id: null,
      scaled_from_food_id: "e",
    });

    // Several items: each item's own gram portion is used; items without grams keep the estimate.
    const many = toReviewList(
      [item({ name: "Paneer", portion: "50 g", kcal: 140 }), item({ name: "Dal", portion: "1 katori" })],
      withGrams,
      { amount: 200, unit: "g" },
    );
    expect(many[0]).toMatchObject({ kcal: 132, protein_g: 8.8, carbs_g: null, fat_g: 10.4, scaled_from_food_id: "f" });
    expect(many[1]).toMatchObject({ name: "Dal", kcal: 150, portion: "1 katori", food_id: null });

    // A non-gram hint or a non-gram serving: Gemini's numbers for the given amount win.
    const [katori] = toReviewList([item({ name: "Dal" })], withGrams, { amount: 1, unit: "katori" });
    expect(katori).toMatchObject({ name: "Dal", kcal: 150, portion: "1 katori", food_id: null });
    const [rice] = toReviewList([item({ name: "Jeera rice", kcal: 120 })], withGrams, { amount: 80, unit: "g" });
    expect(rice).toMatchObject({ name: "Jeera rice", kcal: 120, portion: "80 g", food_id: null });
  });

  it("finds grams in serving text and scales food values", () => {
    expect(gramsIn("100 g")).toBe(100);
    expect(gramsIn("1 bowl (250 g)")).toBe(250);
    expect(gramsIn("60gm")).toBe(60);
    expect(gramsIn("1,5 grams")).toBe(1.5);
    expect(gramsIn("1 katori")).toBeNull();
    expect(gramsIn("1 kg")).toBeNull();
    expect(gramsIn("5 mg")).toBeNull();
    expect(gramsIn(null)).toBeNull();
    expect(scaleFood({ kcal: 165, protein_g: 31, carbs_g: null, fat_g: 3.6 }, 0.6)).toEqual({
      kcal: 99,
      protein_g: 18.6,
      carbs_g: null,
      fat_g: 2.2,
    });
  });

  it("treats an empty or all-unsure answer as unreadable", () => {
    expect(isUnreadable([])).toBe(true);
    expect(isUnreadable([item({ confidence: 0.1 }), item({ confidence: 0.2 })])).toBe(true);
    expect(isUnreadable([item({ confidence: 0.1 }), item({ confidence: 0.6 })])).toBe(false);
  });
});

describe("portion hint schema", () => {
  it("accepts 0 < amount ≤ 5000 in a known unit", () => {
    expect(portionHintSchema.safeParse({ amount: 60, unit: "g" }).success).toBe(true);
    expect(portionHintSchema.safeParse({ amount: 5000, unit: "ml" }).success).toBe(true);
    expect(portionHintSchema.safeParse({ amount: 0.5, unit: "katori" }).success).toBe(true);
    for (const u of PORTION_UNITS) expect(portionHintSchema.safeParse({ amount: 1, unit: u }).success).toBe(true);
    expect(portionHintSchema.safeParse({ amount: 0, unit: "g" }).success).toBe(false);
    expect(portionHintSchema.safeParse({ amount: -5, unit: "g" }).success).toBe(false);
    expect(portionHintSchema.safeParse({ amount: 5000.1, unit: "g" }).success).toBe(false);
    expect(portionHintSchema.safeParse({ amount: Number.NaN, unit: "g" }).success).toBe(false);
    expect(portionHintSchema.safeParse({ amount: "60", unit: "g" }).success).toBe(false);
    expect(portionHintSchema.safeParse({ amount: 60, unit: "kg" }).success).toBe(false);
    expect(portionHintSchema.safeParse({ amount: 60 }).success).toBe(false);
  });

  it("reads the form: empty → no hint, bad → undefined, decimal comma ok", () => {
    expect(parsePortionHint("", "g")).toBeNull();
    expect(parsePortionHint("  ", "katori")).toBeNull();
    expect(parsePortionHint("60", "g")).toEqual({ amount: 60, unit: "g" });
    expect(parsePortionHint("1,5", "cup")).toEqual({ amount: 1.5, unit: "cup" });
    expect(parsePortionHint("0", "g")).toBeUndefined();
    expect(parsePortionHint("abc", "g")).toBeUndefined();
    expect(parsePortionHint("6000", "g")).toBeUndefined();
    expect(parsePortionHint("60", "oz")).toBeUndefined();
  });
});

describe("daily budget window", () => {
  it("follows the Pacific calendar, like Google's daily quota reset", () => {
    // 07:59 UTC on 5 Dec is still 4 Dec 23:59 in Los Angeles (PST, UTC−8).
    expect(usageDay(new Date("2026-12-05T07:59:00Z"))).toBe("2026-12-04");
    expect(usageDay(new Date("2026-12-05T08:00:00Z"))).toBe("2026-12-05");
    // Summer time (PDT, UTC−7).
    expect(usageDay(new Date("2026-07-01T06:59:00Z"))).toBe("2026-06-30");
    expect(usageDay(new Date("2026-07-01T07:00:00Z"))).toBe("2026-07-01");
  });

  it("reads the limit from the environment, falling back to 50", () => {
    expect(DEFAULT_DAILY_LIMIT).toBe(50);
    expect(dailyLimit(undefined)).toBe(50);
    expect(dailyLimit("")).toBe(50);
    expect(dailyLimit("abc")).toBe(50);
    expect(dailyLimit("0")).toBe(50);
    expect(dailyLimit("2.5")).toBe(50);
    expect(dailyLimit("500")).toBe(500);
  });

  it("maps quota and auth errors to friendly messages", () => {
    expect(messageForStatus(429)).toBe("quota");
    expect(messageForStatus(403)).toBe("notConfigured");
    expect(messageForStatus(500)).toBe("failed");
  });
});
