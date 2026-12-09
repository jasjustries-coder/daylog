/** Response helpers for the session-authenticated data routes (FR-SET-3/4). */
export const NO_STORE = { "Cache-Control": "no-store, private" } as const;

export function unauthorized(): Response {
  return Response.json({ ok: false, error: "Sign in again." }, { status: 401, headers: NO_STORE });
}

/** `attachment; filename="…"` with a plain ASCII name. */
export function attachment(filename: string): string {
  return `attachment; filename="${filename.replace(/[^\w.-]/g, "_")}"`;
}

/** The uncompressed size from a gzip trailer (mod 4 GB), or null when the bytes are not gzip. */
export function gzipSize(body: Uint8Array): number | null {
  const n = body.length;
  if (n <= 18 || body[0] !== 0x1f || body[1] !== 0x8b) return null;
  return (body[n - 4]! | (body[n - 3]! << 8) | (body[n - 2]! << 16) | (body[n - 1]! << 24)) >>> 0;
}
