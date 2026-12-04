import { describe, expect, it } from "vitest";
import { createSpendSchema, updateSpendSchema } from "@/lib/schemas/spend";
import {
  formatRupees,
  formatRupeesShort,
  groupIndian,
  MAX_SPEND_PAISE,
  monthLabel,
  paiseToInput,
  parseRupees,
  rupeesToPaise,
  sumPaise,
} from "@/lib/spend";

describe("groupIndian", () => {
  it("groups the last three digits, then pairs", () => {
    expect(groupIndian("0")).toBe("0");
    expect(groupIndian("999")).toBe("999");
    expect(groupIndian("1000")).toBe("1,000");
    expect(groupIndian("125000")).toBe("1,25,000");
    expect(groupIndian("1234567")).toBe("12,34,567");
    expect(groupIndian("100000000")).toBe("10,00,00,000");
  });
});

describe("formatRupees", () => {
  it("formats paise as ₹ with Indian grouping", () => {
    expect(formatRupees(12_500_000)).toBe("₹1,25,000");
    expect(formatRupees(25_000)).toBe("₹250");
    expect(formatRupees(24_950)).toBe("₹249.50");
    expect(formatRupees(5)).toBe("₹0.05");
    expect(formatRupees(0)).toBe("₹0");
    expect(formatRupees(MAX_SPEND_PAISE)).toBe("₹1,00,00,000");
  });

  it("can always show paise, and marks negatives", () => {
    expect(formatRupees(25_000, { decimals: "always" })).toBe("₹250.00");
    expect(formatRupees(-4_000)).toBe("−₹40");
  });

  it("short labels use k, lakh and crore", () => {
    expect(formatRupeesShort(95_000)).toBe("₹950");
    expect(formatRupeesShort(120_000)).toBe("₹1.2k");
    expect(formatRupeesShort(15_000_000)).toBe("₹1.5L");
    expect(formatRupeesShort(200_000_000_0)).toBe("₹2Cr");
  });
});

describe("parseRupees", () => {
  it("reads what people type", () => {
    expect(parseRupees("250")).toBe(25_000);
    expect(parseRupees("249.5")).toBe(24_950);
    expect(parseRupees("249.50")).toBe(24_950);
    expect(parseRupees("₹ 1,25,000")).toBe(12_500_000);
    expect(parseRupees("1 25 000")).toBe(12_500_000);
    expect(parseRupees("Rs. 99")).toBe(9_900);
    expect(parseRupees("INR 10")).toBe(1_000);
    expect(parseRupees(".5")).toBe(50);
    expect(parseRupees(" 12. ")).toBe(1_200);
  });

  it("rejects zero, negatives, three decimals, text and more than ₹1 crore", () => {
    for (const bad of ["", "0", "0.00", "-5", "1.234", "abc", "12a", "1.2.3", "100000001"]) {
      expect(parseRupees(bad), bad).toBeNull();
    }
    expect(parseRupees("10000000")).toBe(MAX_SPEND_PAISE);
  });

  it("round-trips through the input string", () => {
    for (const p of [1, 50, 9_900, 24_950, 12_500_000]) expect(parseRupees(paiseToInput(p))).toBe(p);
    expect(paiseToInput(24_950)).toBe("249.50");
    expect(paiseToInput(12_500_000)).toBe("125000");
  });
});

describe("rupeesToPaise", () => {
  it("converts agent amounts exactly", () => {
    expect(rupeesToPaise(180)).toBe(18_000);
    expect(rupeesToPaise(249.5)).toBe(24_950);
    expect(rupeesToPaise(0.1 + 0.2)).toBe(30);
    expect(rupeesToPaise(19.99)).toBe(1_999);
  });

  it("refuses zero, negatives, NaN, sub-paise and too large", () => {
    for (const bad of [0, -1, Number.NaN, Infinity, 1.005, 10_000_001])
      expect(rupeesToPaise(bad), String(bad)).toBeNull();
  });
});

describe("sums and labels", () => {
  it("sums paise", () => {
    expect(sumPaise([{ amount_paise: 100 }, { amount_paise: 24_950 }])).toBe(25_050);
    expect(sumPaise([])).toBe(0);
  });

  it("labels months", () => {
    expect(monthLabel("2026-12")).toBe("Dec 2026");
    expect(monthLabel("2027-01")).toBe("Jan 2027");
    expect(monthLabel("2026-13")).toBe("2026-13");
    expect(monthLabel("nope")).toBe("nope");
  });
});

describe("spend schemas", () => {
  const cat = "7f1c2a4e-1b2c-4d3e-8f90-123456789abc";

  it("accepts a quick spend and normalises the note", () => {
    const r = createSpendSchema.parse({ amount_paise: 18_000, category_id: cat, note: "  " });
    expect(r).toEqual({ amount_paise: 18_000, category_id: cat, note: null });
  });

  it("rejects non-integer, zero and oversized paise", () => {
    expect(createSpendSchema.safeParse({ amount_paise: 1.5 }).success).toBe(false);
    expect(createSpendSchema.safeParse({ amount_paise: 0 }).success).toBe(false);
    expect(createSpendSchema.safeParse({ amount_paise: MAX_SPEND_PAISE + 1 }).success).toBe(false);
  });

  it("needs a 24-hour time when editing", () => {
    expect(updateSpendSchema.safeParse({ amount_paise: 100, time: "13:30" }).success).toBe(true);
    expect(updateSpendSchema.safeParse({ amount_paise: 100, time: "1:30 pm" }).success).toBe(false);
    expect(updateSpendSchema.safeParse({ amount_paise: 100 }).success).toBe(false);
  });
});
