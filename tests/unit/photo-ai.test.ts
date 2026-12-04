import { describe, expect, it } from "vitest";
import {
  buildGeminiRequest,
  dailyLimit,
  DEFAULT_DAILY_LIMIT,
  geminiUrl,
  isUnreadable,
  itemNameFor,
  matchMyFood,
  messageForStatus,
  normalizeFoodName,
  parseGeminiResponse,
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

  it("prefers an exact name, then the closest word match", () => {
    expect(matchMyFood("roti", foods)?.id).toBe("b");
    expect(matchMyFood("Rotis", foods)?.id).toBe("b");
    expect(matchMyFood("Dal", foods)?.id).toBe("a");
    expect(matchMyFood("Jeera Rice", foods)?.id).toBe("d");
    expect(matchMyFood("Paneer butter masala", foods)).toBeNull();
    expect(matchMyFood("   ", foods)).toBeNull();
  });

  it("uses My Foods values when matched and unticks unsure items", () => {
    const list = toReviewList([item({ name: "Dal" }), item({ name: "Mystery curry", confidence: 0.3 })], foods);
    expect(list[0]).toMatchObject({ food_id: "a", name: "Dal tadka", kcal: 180, portion: "1 katori", selected: true });
    expect(list[1]).toMatchObject({ food_id: null, name: "Mystery curry", kcal: 150, selected: false });
  });

  it("names a custom item with its portion, within 80 characters", () => {
    expect(itemNameFor({ name: "Dal", portion: "1 katori" })).toBe("Dal (1 katori)");
    expect(itemNameFor({ name: "Dal tadka", portion: "1 katori", food_id: "a" })).toBe("Dal tadka");
    expect(itemNameFor({ name: "x".repeat(75), portion: "2 bowls" })).toBe("x".repeat(75));
  });

  it("treats an empty or all-unsure answer as unreadable", () => {
    expect(isUnreadable([])).toBe(true);
    expect(isUnreadable([item({ confidence: 0.1 }), item({ confidence: 0.2 })])).toBe(true);
    expect(isUnreadable([item({ confidence: 0.1 }), item({ confidence: 0.6 })])).toBe(false);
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
