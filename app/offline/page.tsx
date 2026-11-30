import type { Metadata } from "next";
import { WifiOff } from "lucide-react";

export const metadata: Metadata = { title: "Offline" };

/** Precached by the service worker; shown when a page is opened offline and was never cached. */
export default function OfflinePage() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-3 px-6 text-center">
      <WifiOff className="size-8 text-muted-foreground" aria-hidden />
      <h1 className="text-xl font-semibold">You are offline</h1>
      <p className="max-w-xs text-sm text-muted-foreground">
        This page has not been opened on this device yet. Reconnect and try again.
      </p>
    </main>
  );
}
