import { renderIcon } from "@/lib/icon-image";

/** Manifest icon, 192×192 PNG (PRD §7 PWA). */
export function GET() {
  return renderIcon(192);
}
