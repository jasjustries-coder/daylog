import type { z } from "zod";

/**
 * Service conventions (shared by UI server actions, and later the REST API and MCP server):
 * - Reads return data and throw `ServiceError` on failure (render error boundaries handle them).
 * - Mutations validate input with Zod and return `Result<T>`; they never throw for expected failures.
 * - Every query filters by `ctx.userId` explicitly, so the same code is safe with a service-role client.
 */
export type Result<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      error: string;
      fieldErrors?: Record<string, string>;
      /** Set when trying again later may succeed (a database hiccup, not bad input); the offline queue retries these. */
      retryable?: boolean;
    };

export class ServiceError extends Error {
  constructor(
    message: string,
    readonly code?: string,
  ) {
    super(message);
    this.name = "ServiceError";
  }
}

export function ok<T>(data: T): Result<T> {
  return { ok: true, data };
}

export function fail(
  error: string,
  fieldErrors?: Record<string, string>,
): { ok: false; error: string; fieldErrors?: Record<string, string> } {
  return fieldErrors ? { ok: false, error, fieldErrors } : { ok: false, error };
}

export function fromZodError(error: z.ZodError): { ok: false; error: string; fieldErrors: Record<string, string> } {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_";
    fieldErrors[key] ??= issue.message;
  }
  return { ok: false, error: error.issues[0]?.message ?? "Invalid input", fieldErrors };
}

/**
 * Database error → user-facing message without leaking internals. Constraint, data and permission errors
 * (SQLSTATE classes 22, 23, 42) are permanent; anything else may pass on a retry.
 */
export function dbFail(
  error: { message: string; code?: string } | null,
  fallback = "Something went wrong. Try again.",
): {
  ok: false;
  error: string;
  retryable?: boolean;
} {
  if (error?.code === "23505") return { ok: false, error: "That already exists." };
  if (error?.code && /^(22|23|42)/.test(error.code)) return { ok: false, error: fallback };
  return { ok: false, error: fallback, retryable: true };
}
