/** Paths reachable without a session. Everything else requires the owner. */
export const PUBLIC_PATHS = ["/login", "/auth/", "/api/health", "/offline"] as const;

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((p) => (p.endsWith("/") ? pathname.startsWith(p) : pathname === p));
}

/** Second lock beside RLS: only OWNER_EMAIL may hold a session (PRD §2). */
export function isOwnerEmail(email: string | null | undefined, ownerEmail: string | undefined): boolean {
  if (!email || !ownerEmail) return false;
  return email.trim().toLowerCase() === ownerEmail.trim().toLowerCase();
}

/** Sessions persist for 30 days on the owner's devices. */
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

/** Only allow same-origin relative redirects after auth. */
export function safeNextPath(next: string | null | undefined, fallback = "/"): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  return next;
}
