import { describe, expect, it } from "vitest";
import { isOwnerEmail, isPublicPath, safeNextPath } from "@/lib/auth";

describe("isOwnerEmail", () => {
  it("matches case- and whitespace-insensitively", () => {
    expect(isOwnerEmail(" Me@Example.com ", "me@example.com")).toBe(true);
  });
  it("rejects other emails and missing values", () => {
    expect(isOwnerEmail("other@example.com", "me@example.com")).toBe(false);
    expect(isOwnerEmail(null, "me@example.com")).toBe(false);
    expect(isOwnerEmail("me@example.com", undefined)).toBe(false);
    expect(isOwnerEmail("", "")).toBe(false);
  });
});

describe("isPublicPath", () => {
  it("allows login, auth callbacks and health", () => {
    expect(isPublicPath("/login")).toBe(true);
    expect(isPublicPath("/auth/confirm")).toBe(true);
    expect(isPublicPath("/api/health")).toBe(true);
    expect(isPublicPath("/offline")).toBe(true);
  });
  it("protects everything else", () => {
    expect(isPublicPath("/")).toBe(false);
    expect(isPublicPath("/login-evil")).toBe(false);
    expect(isPublicPath("/api/health/extra")).toBe(false);
    expect(isPublicPath("/settings")).toBe(false);
  });
});

describe("safeNextPath", () => {
  it("keeps same-origin relative paths", () => {
    expect(safeNextPath("/day/2026-11-30")).toBe("/day/2026-11-30");
  });
  it("rejects absolute and protocol-relative URLs", () => {
    expect(safeNextPath("https://evil.test")).toBe("/");
    expect(safeNextPath("//evil.test")).toBe("/");
    expect(safeNextPath("/\\evil.test")).toBe("/");
    expect(safeNextPath(null)).toBe("/");
  });
});
