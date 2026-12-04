/** Quick-add "Spend" → the Today card's spend sheet, in place (no navigation, so instant and offline-safe). */
export const OPEN_SPEND_EVENT = "daylog:open-spend";

export function openSpendSheet() {
  window.dispatchEvent(new Event(OPEN_SPEND_EVENT));
}
