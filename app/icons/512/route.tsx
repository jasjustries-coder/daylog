import { renderIcon } from "@/lib/icon-image";

/** Manifest icon, 512×512 PNG (PRD §7 PWA). */
export function GET() {
  return renderIcon(512);
}
