import { renderIcon } from "@/lib/icon-image";

/** Maskable manifest icon, 512×512 PNG with the mark inside the safe zone. */
export function GET() {
  return renderIcon(512, { maskable: true });
}
