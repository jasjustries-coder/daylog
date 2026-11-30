import { ImageResponse } from "next/og";
import { BRAND } from "@/lib/brand";

/**
 * Daylog app icon: a teal square with a sun-rise mark. `maskable` keeps the mark inside the
 * 80% safe zone; `rounded` is for browser tab icons.
 */
export function renderIcon(size: number, opts: { maskable?: boolean; rounded?: boolean } = {}) {
  const mark = Math.round(size * (opts.maskable ? 0.46 : 0.6));
  const stroke = Math.max(2, Math.round(mark * 0.11));
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: BRAND.accent,
        borderRadius: opts.rounded ? size * 0.22 : 0,
      }}
    >
      <div style={{ width: mark, height: mark, display: "flex", flexDirection: "column", alignItems: "center" }}>
        {/* half sun */}
        <div
          style={{
            width: mark * 0.7,
            height: mark * 0.35,
            marginTop: mark * 0.22,
            borderTopLeftRadius: mark,
            borderTopRightRadius: mark,
            background: BRAND.accentForeground,
          }}
        />
        {/* horizon */}
        <div
          style={{
            width: mark,
            height: stroke,
            marginTop: stroke,
            borderRadius: stroke,
            background: BRAND.accentForeground,
          }}
        />
        <div
          style={{
            width: mark * 0.6,
            height: stroke,
            marginTop: stroke,
            borderRadius: stroke,
            background: BRAND.accentForeground,
            opacity: 0.7,
          }}
        />
      </div>
    </div>,
    { width: size, height: size },
  );
}
