/**
 * Spending amounts (FR-SPEND-1). Stored as integer paise (₹1 = 100 paise) so sums are exact; shown as ₹ with
 * Indian digit grouping (₹1,25,000). Pure helpers, shared by the client keypad, services and agent tools.
 */

/** Largest single spend: ₹1 crore. */
export const MAX_SPEND_PAISE = 1_000_000_000;

/** Indian grouping of a non-negative integer string: last three digits, then pairs ("125000" → "1,25,000"). */
export function groupIndian(digits: string): string {
  if (digits.length <= 3) return digits;
  const last3 = digits.slice(-3);
  const rest = digits.slice(0, -3);
  return `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",")},${last3}`;
}

/**
 * Paise → "₹1,25,000" or "₹250.50". Paise show only when not zero, unless `decimals` is "always".
 * Negative values get a leading minus ("−₹40").
 */
export function formatRupees(paise: number, opts: { decimals?: "auto" | "always" } = {}): string {
  const rounded = Math.round(paise);
  const sign = rounded < 0 ? "−" : "";
  const abs = Math.abs(rounded);
  const rupees = Math.floor(abs / 100);
  const rest = abs % 100;
  const showDecimals = opts.decimals === "always" || rest !== 0;
  return `${sign}₹${groupIndian(String(rupees))}${showDecimals ? `.${String(rest).padStart(2, "0")}` : ""}`;
}

/** Compact axis label: ₹950, ₹1.2k, ₹1.5L, ₹2Cr (lakh and crore, not million). */
export function formatRupeesShort(paise: number): string {
  const r = Math.round(paise) / 100;
  const abs = Math.abs(r);
  const trim = (n: number) => String(Math.round(n * 10) / 10);
  if (abs >= 1e7) return `₹${trim(r / 1e7)}Cr`;
  if (abs >= 1e5) return `₹${trim(r / 1e5)}L`;
  if (abs >= 1e3) return `₹${trim(r / 1e3)}k`;
  return `₹${Math.round(r)}`;
}

/** ₹ as a number (e.g. from an agent: 249.5) → paise, or null when not a valid amount. */
export function rupeesToPaise(rupees: number): number | null {
  if (!Number.isFinite(rupees) || rupees <= 0) return null;
  const paise = Math.round(rupees * 100);
  if (Math.abs(rupees * 100 - paise) > 1e-6) return null; // more than two decimals
  return paise > 0 && paise <= MAX_SPEND_PAISE ? paise : null;
}

/**
 * What someone typed → paise, or null. Accepts "250", "249.5", "₹ 1,25,000", "1 25 000" and "Rs. 99";
 * rejects zero, negatives, more than two decimals, letters and amounts above ₹1 crore.
 */
export function parseRupees(text: string): number | null {
  const cleaned = text
    .trim()
    .replace(/^(₹|rs\.?|inr)\s*/i, "")
    .replace(/[,\s]/g, "");
  if (!/^\d+(\.\d{0,2})?$/.test(cleaned) && !/^\.\d{1,2}$/.test(cleaned)) return null;
  const [whole = "0", frac = ""] = cleaned.split(".");
  const paise = Number(whole || "0") * 100 + Number(frac.padEnd(2, "0") || "0");
  return paise > 0 && paise <= MAX_SPEND_PAISE ? paise : null;
}

/** Paise → the editable string for the amount field ("125000", "249.50"). */
export function paiseToInput(paise: number): string {
  const rupees = Math.floor(paise / 100);
  const rest = paise % 100;
  return rest === 0 ? String(rupees) : `${rupees}.${String(rest).padStart(2, "0")}`;
}

export function sumPaise(rows: readonly { amount_paise: number }[]): number {
  return rows.reduce((s, r) => s + r.amount_paise, 0);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12" → "Dec 2026". Returns the input when it is not a YYYY-MM month. */
export function monthLabel(month: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  const name = m ? MONTHS[Number(m[2]) - 1] : undefined;
  return m && name ? `${name} ${m[1]}` : month;
}
