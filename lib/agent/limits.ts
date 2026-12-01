/** Agent request limits (FR-AGT-7). Counting happens in Postgres (`agent_rate_hit`); these are the pure parts. */
export const RATE_LIMIT_PER_MINUTE = 60;
export const MAX_BODY_BYTES = 1024 * 1024;

/** Start of the fixed one-minute window an instant falls in (matches `date_trunc('minute', now())`). */
export function rateWindowStart(now: Date): Date {
  const d = new Date(now);
  d.setUTCSeconds(0, 0);
  return d;
}

/** Whole seconds until the window resets (at least 1). */
export function retryAfterSeconds(resetAt: Date, now: Date = new Date()): number {
  return Math.max(1, Math.ceil((resetAt.getTime() - now.getTime()) / 1000));
}

export function rateLimitHeaders(input: { used: number; resetAt: Date; now?: Date }): Record<string, string> {
  const remaining = Math.max(0, RATE_LIMIT_PER_MINUTE - input.used);
  return {
    "RateLimit-Limit": String(RATE_LIMIT_PER_MINUTE),
    "RateLimit-Remaining": String(remaining),
    "RateLimit-Reset": String(retryAfterSeconds(input.resetAt, input.now)),
  };
}

export type BodyResult = { ok: true; value: unknown } | { ok: false; status: 400 | 413; message: string };

/**
 * Reads a JSON body with a hard byte cap: a declared Content-Length over the cap is refused before reading, and
 * the stream is cut off as soon as it passes the cap. An empty body is `{}`.
 */
export async function readJsonBody(request: Request, maxBytes = MAX_BODY_BYTES): Promise<BodyResult> {
  const tooLarge = { ok: false, status: 413, message: `Request body is larger than ${maxBytes} bytes.` } as const;
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) return tooLarge;
  if (!request.body) return { ok: true, value: {} };
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => {});
      return tooLarge;
    }
    chunks.push(value);
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) return { ok: true, value: {} };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, status: 400, message: "Request body must be valid JSON." };
  }
}
