import { Suspense, type ReactNode } from "react";
import { PhotoQueueRunner } from "@/components/food/photo-queue";
import { AppNav, NavShell } from "@/components/nav/app-nav";
import { KeyboardInset } from "@/components/pwa/keyboard-inset";
import { RunningTimerBar } from "@/components/today/running-timer-bar";
import { Toaster } from "@/components/ui/sonner";

/** App shell (PRD §6): bottom tabs < 640px, rail 640–1023px, sidebar ≥ 1024px; running timer on every screen. */
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <Suspense fallback={<NavShell pathname={null} />}>
        <AppNav />
      </Suspense>
      <div className="flex min-h-dvh flex-col sm:pl-20 lg:pl-60">
        <Suspense fallback={null}>
          <RunningTimerBar />
        </Suspense>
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
      <PhotoQueueRunner />
    </>
  );
}
