import { describe, expect, it } from "vitest";
import {
  isBarcode,
  normalizeBarcode,
  offDisplayName,
  offProductResponseToFood,
  offProductToFood,
  offRequestUrl,
  offSearchToFoods,
} from "@/lib/openfoodfacts";
import product from "../fixtures/openfoodfacts/product.json";
import search from "../fixtures/openfoodfacts/search.json";

describe("offSearchToFoods (fixture)", () => {
  const foods = offSearchToFoods(search);

  it("drops products without a name or without kcal and protein", () => {
    expect(foods.map((f) => f.name)).toEqual(["Rolled Oats", "Oat Protein Bar", "Oat Drink"]);
  });

  it("uses per-100 g values when the product has no serving data", () => {
    expect(foods[0]).toEqual({
      name: "Rolled Oats",
      brand: "Daylog Mills",
      barcode: "2000000000015",
      basis: "100g",
      serving_desc: "100 g",
      kcal: 379,
      protein_g: 13.2,
      carbs_g: 67.7,
      fat_g: 6.5,
    });
  });

  it("prefers per-serving values and says which serving", () => {
    expect(foods[1]).toMatchObject({
      basis: "serving",
      serving_desc: "1 serving (60 g)",
      kcal: 220,
      protein_g: 20,
      carbs_g: 22,
      fat_g: 7,
    });
  });

  it("converts kJ to kcal, reads decimal commas, and keeps missing fat missing", () => {
    expect(foods[2]).toMatchObject({ brand: null, kcal: 43, protein_g: 0.5, carbs_g: 6.6, fat_g: null });
  });

  it("limits the number of results and tolerates junk", () => {
    expect(offSearchToFoods(search, 1)).toHaveLength(1);
    expect(offSearchToFoods(null)).toEqual([]);
    expect(offSearchToFoods({ products: "nope" })).toEqual([]);
  });
});

describe("offProductResponseToFood (fixture)", () => {
  it("reads a found product", () => {
    expect(offProductResponseToFood(product)).toMatchObject({
      name: "Oat Protein Bar",
      barcode: "2000000000022",
      basis: "serving",
      kcal: 220,
    });
  });

  it("returns null when not found", () => {
    expect(offProductResponseToFood({ status: 0, status_verbose: "product not found" })).toBeNull();
    expect(offProductResponseToFood(undefined)).toBeNull();
  });
});

describe("offProductToFood edge cases", () => {
  it("falls back to per 100 g when the serving has kcal but no protein", () => {
    const food = offProductToFood({
      product_name: "Half data",
      serving_size: "30 g",
      nutriments: { "energy-kcal_serving": 120, "energy-kcal_100g": 400, proteins_100g: 10 },
    });
    expect(food).toMatchObject({ basis: "100g", kcal: 400, protein_g: 10 });
  });

  it("ignores negative or non-numeric values", () => {
    expect(
      offProductToFood({ product_name: "Bad", nutriments: { "energy-kcal_100g": -5, proteins_100g: 1 } }),
    ).toBeNull();
    expect(
      offProductToFood({ product_name: "Bad", nutriments: { "energy-kcal_100g": "x", proteins_100g: 1 } }),
    ).toBeNull();
  });

  it("rejects codes that are not digits", () => {
    expect(
      offProductToFood({ code: "abc", product_name: "X", nutriments: { "energy-kcal_100g": 1, proteins_100g: 1 } })
        ?.barcode,
    ).toBeNull();
  });
});

describe("offRequestUrl", () => {
  it("looks up a barcode as a product", () => {
    const { url, barcode } = offRequestUrl("https://world.openfoodfacts.org/", " 3017620 422003 ");
    expect(barcode).toBe(true);
    expect(url).toMatch(/^https:\/\/world\.openfoodfacts\.org\/api\/v2\/product\/3017620422003\.json\?fields=/);
  });

  it("searches names with the query encoded", () => {
    const { url, barcode } = offRequestUrl("http://127.0.0.1:4102", "peanut butter & jam", 20);
    expect(barcode).toBe(false);
    const u = new URL(url);
    expect(u.pathname).toBe("/cgi/search.pl");
    expect(u.searchParams.get("search_terms")).toBe("peanut butter & jam");
    expect(u.searchParams.get("json")).toBe("1");
    expect(u.searchParams.get("page_size")).toBe("20");
  });
});

describe("barcodes and names", () => {
  it("recognises 8–14 digit barcodes", () => {
    expect(isBarcode("3017620422003")).toBe(true);
    expect(isBarcode("12345678")).toBe(true);
    expect(isBarcode("1234567")).toBe(false);
    expect(isBarcode("oats")).toBe(false);
    expect(isBarcode("301762042200a")).toBe(false);
  });

  it("strips spaces and dashes", () => {
    expect(normalizeBarcode("3 017620-422003")).toBe("3017620422003");
  });

  it("adds the brand unless the name already has it", () => {
    expect(offDisplayName({ name: "Rolled Oats", brand: "Daylog Mills" })).toBe("Rolled Oats (Daylog Mills)");
    expect(offDisplayName({ name: "Daylog Mills Oats", brand: "Daylog Mills" })).toBe("Daylog Mills Oats");
    expect(offDisplayName({ name: "Oats", brand: null })).toBe("Oats");
    const long = offDisplayName({ name: "x".repeat(80), brand: "Brand" });
    expect(long.length).toBeLessThanOrEqual(80);
    expect(long.endsWith(" (Brand)")).toBe(true);
  });
});
