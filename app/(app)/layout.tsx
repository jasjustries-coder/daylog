import { Suspense, type ReactNode } from "react";
import { AppNav, NavShell } from "@/components/nav/app-nav";
import { UsageDot } from "@/components/nav/usage-dot";
import { OfflineSync, PendingChangesBadge } from "@/components/offline/sync";
import { KeyboardInset } from "@/components/pwa/keyboard-inset";
import { RunningTimerBar } from "@/components/today/running-timer-bar";
import { Toaster } from "@/components/ui/sonner";

/** App shell (PRD §6): bottom tabs < 640px, rail 640–1023px, sidebar ≥ 1024px; running timer on every screen. */
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <Suspense fallback={<NavShell pathname={null} />}>
        <AppNav
          moreBadge={
            <Suspense fallback={null}>
              <UsageDot />
            </Suspense>
          }
        />
      </Suspense>
      <div className="flex min-h-dvh flex-col sm:pl-20 lg:pl-60">
        <Suspense fallback={null}>
          <RunningTimerBar />
        </Suspense>
        {/* Offline queue: bottom left, clear of the quick-add button (right) and the toasts (centre). */}
        <div className="pointer-events-none fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] left-[max(1rem,env(safe-area-inset-left))] z-40 sm:bottom-[max(1.5rem,env(safe-area-inset-bottom))] sm:left-24 lg:left-64 [&>*]:pointer-events-auto">
          <PendingChangesBadge />
        </div>
        <main
          id="main"
          className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 pt-[max(1.25rem,env(safe-area-inset-top))] pr-[max(1rem,env(safe-area-inset-right))] pb-[calc(6rem+env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] sm:px-6 sm:pt-8 sm:pb-10 lg:px-8"
        >
          {children}
        </main>
      </div>
      <Toaster
        position="bottom-center"
        mobileOffset={{ bottom: "calc(5rem + env(safe-area-inset-bottom))" }}
        closeButton={false}
      />
      <KeyboardInset />
      <OfflineSync />
    </>
  );
}
