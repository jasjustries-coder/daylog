import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "./actions";

async function SignedInAs() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const email = data?.claims?.email;
  if (!email) redirect("/login");
  return <p className="text-sm text-muted-foreground">Signed in as {String(email)}</p>;
}

export default function TodayPage() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col gap-6 px-4 py-8">
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">Today</h1>
        <form action={signOut}>
          <Button type="submit" variant="outline" className="h-11">
            Sign out
          </Button>
        </form>
      </header>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
        <SignedInAs />
      </Suspense>
      <p className="text-muted-foreground">No plan for today yet — planning arrives in the next release.</p>
    </main>
  );
}
