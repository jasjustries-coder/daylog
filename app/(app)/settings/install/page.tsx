import type { Metadata } from "next";
import { Share, SquarePlus } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { signOut } from "../../actions";
import { BackToSettings } from "../back-link";

export const metadata: Metadata = { title: "Install on iPhone" };

export default function InstallPage() {
  return (
    <>
      <BackToSettings />
      <PageHeader title="Install on iPhone" description="Daylog runs full screen from your home screen, like an app." />
      <ol className="flex max-w-xl list-none flex-col gap-4">
        <li className="flex gap-4 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">
            1
          </span>
          <p>
            Open Daylog in <strong>Safari</strong> (other browsers on iPhone cannot install apps).
          </p>
        </li>
        <li className="flex gap-4 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">
            2
          </span>
          <p>
            Tap <Share className="inline size-4 align-text-bottom" aria-label="Share" /> <strong>Share</strong> in the
            toolbar.
          </p>
        </li>
        <li className="flex gap-4 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">
            3
          </span>
          <p>
            Scroll down and tap <SquarePlus className="inline size-4 align-text-bottom" aria-hidden />{" "}
            <strong>Add to Home Screen</strong>, then <strong>Add</strong>.
          </p>
        </li>
        <li className="flex gap-4 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">
            4
          </span>
          <p>Open Daylog from the new icon and sign in once. Your session lasts 30 days.</p>
        </li>
      </ol>
      <p className="max-w-xl text-sm text-muted-foreground">
        On Android, Chrome offers <strong>Install app</strong> from its menu. Reminders (later) work on iPhone only in
        the installed app, on iOS 16.4 or later.
      </p>
      <form action={signOut}>
        <Button type="submit" variant="outline" className="h-11 px-4">
          Sign out
        </Button>
      </form>
    </>
  );
}
