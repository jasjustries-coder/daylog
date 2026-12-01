/**
 * Audit-log redaction (FR-AGT-6). Inputs are stored with secrets removed: values under secret-looking keys,
 * anything that looks like a Daylog token, bearer header or JWT, and the token of a signed URL. Long strings are
 * clipped so a large note never bloats the log.
 */
export const REDACTED = "[redacted]";
const SECRET_KEY = /(token|secret|password|passwd|authorization|api[_-]?key|cookie|session)/i;
const TOKEN_VALUE = /\bdl_[A-Za-z0-9_-]{20,}/g;
const BEARER_VALUE = /\bBearer\s+\S+/gi;
const JWT_VALUE = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g;
const URL_TOKEN = /([?&]token=)[^&\s]+/gi;
export const MAX_STRING = 2000;
const MAX_DEPTH = 8;

function redactString(value: string): string {
  const cleaned = value
    .replace(TOKEN_VALUE, REDACTED)
    .replace(BEARER_VALUE, REDACTED)
    .replace(JWT_VALUE, REDACTED)
    .replace(URL_TOKEN, `$1${REDACTED}`);
  return cleaned.length > MAX_STRING ? `${cleaned.slice(0, MAX_STRING)}…` : cleaned;
}

export function redactSecrets(value: unknown, depth = 0): unknown {
  if (depth > MAX_DEPTH) return "[truncated]";
  if (typeof value === "string") return redactString(value);
  if (Array.isArray(value)) return value.slice(0, 200).map((v) => redactSecrets(v, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value)) {
      out[key] = SECRET_KEY.test(key) ? REDACTED : redactSecrets(v, depth + 1);
    }
    return out;
  }
  return value;
}
