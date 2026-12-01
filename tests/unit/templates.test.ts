import { describe, expect, it } from "vitest";
import { DEFAULT_TEMPLATE_SETS, planTemplateSets, templateItemsFromSets, templateOption } from "@/lib/templates";
import { EMPTY_SET } from "@/lib/workouts";

describe("planTemplateSets", () => {
  const last = [
    { reps: 10, weight_kg: 60 },
    { reps: 8, weight_kg: 65 },
  ];

  it("pre-fills each planned set from the same set last time, repeating the last one", () => {
    expect(planTemplateSets("strength", 3, 12, last)).toEqual([
      { ...EMPTY_SET, reps: 10, weight_kg: 60 },
      { ...EMPTY_SET, reps: 8, weight_kg: 65 },
      { ...EMPTY_SET, reps: 8, weight_kg: 65 },
    ]);
  });

  it("uses the template reps and no weight without history", () => {
    expect(planTemplateSets("strength", 2, 12, [])).toEqual([
      { ...EMPTY_SET, reps: 12 },
      { ...EMPTY_SET, reps: 12 },
    ]);
    expect(planTemplateSets("strength", 1, null, [])).toEqual([{ ...EMPTY_SET, reps: 10 }]);
  });

  it("without a set count, plans as many sets as last time, else the default", () => {
    expect(planTemplateSets("strength", null, null, last)).toHaveLength(2);
    expect(planTemplateSets("strength", null, null, [])).toHaveLength(DEFAULT_TEMPLATE_SETS);
  });

  it("carries time, distance and heart rate for cardio", () => {
    expect(planTemplateSets("cardio", 1, 10, [{ duration_s: 1500, distance_km: 5, avg_hr: 140, reps: 3 }])).toEqual([
      { ...EMPTY_SET, duration_s: 1500, distance_km: 5, avg_hr: 140 },
    ]);
  });
});

describe("templateItemsFromSets", () => {
  it("keeps the order of first sets, counts sets and keeps the last reps", () => {
    expect(
      templateItemsFromSets([
        { exercise_id: "bench", reps: 10 },
        { exercise_id: "row", reps: 12 },
        { exercise_id: "bench", reps: 8 },
        { exercise_id: "run", reps: null },
      ]),
    ).toEqual([
      { exercise_id: "bench", default_sets: 2, default_reps: 8 },
      { exercise_id: "row", default_sets: 1, default_reps: 12 },
      { exercise_id: "run", default_sets: 1, default_reps: null },
    ]);
  });
});

describe("templateOption", () => {
  const items = (names: string[]) => names.map((name) => ({ exercise: { name } }));

  it("summarises up to two exercise names", () => {
    expect(templateOption({ id: "t", name: "Push", items: items(["Bench", "Dips"]) }).summary).toBe("Bench, Dips");
    expect(templateOption({ id: "t", name: "Push", items: items(["A", "B", "C", "D"]) }).summary).toBe("A, B +2 more");
    expect(templateOption({ id: "t", name: "Empty", items: [] }).summary).toBe("No exercises");
  });
});
