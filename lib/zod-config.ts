import { config } from "zod";

/**
 * Imported (for its side effect) by every module that builds zod schemas, before they are built. The CSP has no
 * 'unsafe-eval', and zod's JIT probe (`new Function`) is reported as a CSP violation in the browser even though
 * zod catches it; jitless skips the probe. The schemas are small, so the interpreted parser costs nothing
 * noticeable on the server either.
 */
config({ jitless: true });
