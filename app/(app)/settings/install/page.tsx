import type { Metadata } from "next";
import { EllipsisVertical, Share, SquarePlus } from "lucide-react";
import type { ReactNode } from "react";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { signOut } from "../../actions";
import { BackToSettings } from "../back-link";

export const metadata: Metadata = { title: "Install the app" };

function Steps({ title, steps }: { title: string; steps: ReactNode[] }) {
  return (
    <section aria-label={title} className="flex max-w-xl flex-col gap-3">
      <h2 className="text-base font-semibold">{title}</h2>
      <ol className="flex list-none flex-col gap-3">
        {steps.map((step, i) => (
          <li key={i} className="flex gap-4 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">
              {i + 1}
            </span>
            <p>{step}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

export default function InstallPage() {
  return (
    <>
      <BackToSettings />
      <PageHeader title="Install the app" description="Daylog runs full screen from your home screen, like an app." />
      <Steps
        title="Android (Chrome)"
        steps={[
          <>
            Open Daylog in <strong>Chrome</strong>.
          </>,
          <>
            Tap <EllipsisVertical className="inline size-4 align-text-bottom" aria-label="Menu" /> <strong>menu</strong>{" "}
            in the top right, then <strong>Install app</strong> (or <strong>Add to Home screen</strong>).
          </>,
          <>
            Tap <strong>Install</strong>, then open Daylog from the new icon and sign in once. Your session lasts 30
            days.
          </>,
        ]}
      />
      <Steps
        title="iPhone (Safari)"
        steps={[
          <>
            Open Daylog in <strong>Safari</strong> (other browsers on iPhone cannot install apps).
          </>,
          <>
            Tap <Share className="inline size-4 align-text-bottom" aria-label="Share" /> <strong>Share</strong> in the
            toolbar.
          </>,
          <>
            Scroll down and tap <SquarePlus className="inline size-4 align-text-bottom" aria-hidden />{" "}
            <strong>Add to Home Screen</strong>, then <strong>Add</strong>.
          </>,
          <>Open Daylog from the new icon and sign in once. Your session lasts 30 days.</>,
        ]}
      />
      <p className="max-w-xl text-sm text-muted-foreground">
        Vibration on rest-timer end and task done works on Android only. Reminders (later) work on iPhone only in the
        installed app, on iOS 16.4 or later.
      </p>
      <form action={signOut}>
        <Button type="submit" variant="outline" className="h-11 px-4">
          Sign out
        </Button>
      </form>
    </>
  );
}
