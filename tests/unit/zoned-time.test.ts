import { describe, expect, it } from "vitest";
import { fromZonedInput, toZonedInput, zoneOffsetMs } from "@/lib/zoned-time";

describe("zoned time inputs", () => {
  it("formats an instant as wall time in the zone", () => {
    expect(toZonedInput("2026-11-30T01:45:00Z", "Asia/Kolkata")).toBe("2026-11-30T07:15");
    expect(toZonedInput("2026-11-30T20:00:00Z", "Asia/Kolkata")).toBe("2026-12-01T01:30");
    expect(toZonedInput(null, "Asia/Kolkata")).toBe("");
    expect(toZonedInput("nope", "Asia/Kolkata")).toBe("");
  });

  it("parses wall time in the zone back to an instant", () => {
    expect(fromZonedInput("2026-11-30T07:15", "Asia/Kolkata")).toBe("2026-11-30T01:45:00.000Z");
    expect(fromZonedInput("2026-12-01T01:30", "Asia/Kolkata")).toBe("2026-11-30T20:00:00.000Z");
    expect(fromZonedInput("2026-11-30T07:15", "UTC")).toBe("2026-11-30T07:15:00.000Z");
  });

  it("round-trips across a DST change", () => {
    // New York: EDT (-4) in July, EST (-5) in December.
    expect(fromZonedInput("2026-07-01T08:00", "America/New_York")).toBe("2026-07-01T12:00:00.000Z");
    expect(fromZonedInput("2026-12-01T08:00", "America/New_York")).toBe("2026-12-01T13:00:00.000Z");
    expect(toZonedInput("2026-07-01T12:00:00Z", "America/New_York")).toBe("2026-07-01T08:00");
  });

  it("rejects invalid wall times", () => {
    expect(fromZonedInput("", "Asia/Kolkata")).toBeNull();
    expect(fromZonedInput("2026-02-30T07:00", "Asia/Kolkata")).toBeNull();
    expect(fromZonedInput("2026-11-30T25:00", "Asia/Kolkata")).toBeNull();
  });

  it("reports the zone offset", () => {
    expect(zoneOffsetMs(new Date("2026-11-30T00:00:00Z"), "Asia/Kolkata")).toBe(19_800_000);
  });
});
