import { describe, expect, it } from "vitest";
import { reflectionIsEmpty } from "@/lib/journal";

describe("reflectionIsEmpty", () => {
  it("is true when every prompt is blank or null", () => {
    expect(reflectionIsEmpty({ reflection_well: null, reflection_bad: " ", reflection_change: "" })).toBe(true);
  });
  it("is false when any prompt has text", () => {
    expect(reflectionIsEmpty({ reflection_well: null, reflection_bad: null, reflection_change: "Sleep" })).toBe(false);
  });
});
