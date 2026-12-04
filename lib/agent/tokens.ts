import { createHash, randomBytes } from "node:crypto";

/**
 * Personal access tokens (FR-AGT-1). Pure helpers: the token is `dl_` + 32 random bytes (base64url), shown once,
 * and only its SHA-256 hash is stored. `token_prefix` (first 6 characters) is kept for display.
 */
export const TOKEN_PREFIX = "dl_";
export const TOKEN_SCOPES = ["read", "read_write"] as const;
export type TokenScope = (typeof TOKEN_SCOPES)[number];
export type ToolScope = "read" | "write";

const TOKEN_RE = /^dl_[A-Za-z0-9_-]{43}$/;

export function generateToken(): string {
  return TOKEN_PREFIX + randomBytes(32).toString("base64url");
}

export function isTokenFormat(value: string): boolean {
  return TOKEN_RE.test(value);
}

/** Hex SHA-256 of the full token. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function displayPrefix(token: string): string {
  return token.slice(0, 6);
}

/** `Authorization: Bearer <token>` → token, or null when missing or malformed. */
export function parseBearer(header: string | null | undefined): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header.trim());
  if (!match) return null;
  return isTokenFormat(match[1]!) ? match[1]! : null;
}

/** FR-AGT-5: read tokens call read tools only; read_write tokens call everything. */
export function scopeAllows(scope: TokenScope, tool: ToolScope): boolean {
  return tool === "read" || scope === "read_write";
}

export type TokenState = { revoked_at: string | null; expires_at: string | null; deleted_at?: string | null };

/** Why a stored token cannot be used right now, or null when it is valid. */
export function tokenProblem(token: TokenState, now: Date = new Date()): "revoked" | "expired" | null {
  if (token.revoked_at || token.deleted_at) return "revoked";
  if (token.expires_at && new Date(token.expires_at).getTime() <= now.getTime()) return "expired";
  return null;
}
