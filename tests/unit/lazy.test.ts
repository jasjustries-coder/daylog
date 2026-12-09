import { describe, expect, it, vi } from "vitest";
import { lazy } from "@/lib/lazy";

describe("lazy", () => {
  it("loads once and shares the result", async () => {
    const load = vi.fn(async () => ({ value: 1 }));
    const get = lazy(load);
    expect(load).not.toHaveBeenCalled();
    const [a, b] = await Promise.all([get(), get()]);
    expect(a).toBe(b);
    expect(await get()).toBe(a);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("forgets a failed load so the next call tries again", async () => {
    const load = vi.fn<() => Promise<string>>().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce("ok");
    const get = lazy(load);
    await expect(get()).rejects.toThrow("offline");
    expect(await get()).toBe("ok");
    expect(await get()).toBe("ok");
    expect(load).toHaveBeenCalledTimes(2);
  });
});
