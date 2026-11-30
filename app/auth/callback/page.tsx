import { CallbackHandler } from "./handler";

export default function AuthCallbackPage() {
  return (
    <main className="flex min-h-dvh items-center justify-center px-4">
      <p className="text-muted-foreground">Signing you in…</p>
      <CallbackHandler />
    </main>
  );
}
