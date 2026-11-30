import { describe, expect, it } from "vitest";
import { extForMime, fitWithin, isOwnPhotoPath, photoPaths } from "@/lib/photos/paths";

const USER = "6f1c2a7e-1111-4a2b-9c3d-123456789abc";
const ID = "0b9e5f1a-2222-4c3d-8e4f-abcdefabcdef";

describe("photoPaths", () => {
  it("builds {user}/{yyyy}/{mm}/{uuid}.webp and the thumb beside it", () => {
    expect(photoPaths({ userId: USER, id: ID, takenAt: new Date("2026-03-05T10:00:00Z"), mime: "image/webp" })).toEqual(
      {
        storagePath: `${USER}/2026/03/${ID}.webp`,
        thumbPath: `${USER}/2026/03/${ID}_thumb.webp`,
      },
    );
  });

  it("uses .jpg when the browser could only encode JPEG", () => {
    const p = photoPaths({ userId: USER, id: ID, takenAt: new Date("2026-12-31T23:00:00Z"), mime: "image/jpeg" });
    expect(p.storagePath).toBe(`${USER}/2026/12/${ID}.jpg`);
    expect(extForMime("image/png")).toBe("jpg");
  });

  it("requires ids", () => {
    expect(() => photoPaths({ userId: "", id: ID, takenAt: new Date(), mime: "image/webp" })).toThrow(RangeError);
  });
});

describe("isOwnPhotoPath", () => {
  it("accepts paths in the user's folder only", () => {
    expect(isOwnPhotoPath(`${USER}/2026/03/${ID}.webp`, USER)).toBe(true);
    expect(isOwnPhotoPath(`${USER}/2026/03/${ID}_thumb.jpg`, USER)).toBe(true);
    expect(isOwnPhotoPath(`other/2026/03/${ID}.webp`, USER)).toBe(false);
    expect(isOwnPhotoPath(`${USER}/../x/2026/03/${ID}.webp`, USER)).toBe(false);
    expect(isOwnPhotoPath(`${USER}/2026/03/${ID}.png`, USER)).toBe(false);
  });
});

describe("fitWithin", () => {
  it("scales the long edge down to the max, keeping the ratio", () => {
    expect(fitWithin(4032, 3024, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(3024, 4032, 320)).toEqual({ width: 240, height: 320 });
  });

  it("never upscales", () => {
    expect(fitWithin(64, 48, 1600)).toEqual({ width: 64, height: 48 });
  });

  it("keeps at least one pixel on extreme ratios", () => {
    expect(fitWithin(10000, 2, 320)).toEqual({ width: 320, height: 1 });
  });

  it("rejects non-positive sizes", () => {
    expect(() => fitWithin(0, 10, 100)).toThrow(RangeError);
  });
});
