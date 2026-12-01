"use client";

import { startTransition, useOptimistic, useState } from "react";
import { Check, Copy, KeyRound, Plus } from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { createApiToken, revokeApiToken } from "@/app/(app)/settings/agent-actions";
import { createTokenSchema, TOKEN_EXPIRY_DAYS } from "@/lib/schemas/agent";
import { Field, NativeSelect, TextInput } from "./field";

export type TokenRow = {
  id: string;
  name: string;
  prefix: string;
  scope: "read" | "read_write";
  state: "active" | "revoked" | "expired";
  created: string;
  lastUsed: string;
  expires: string;
};

const SCOPE_LABEL = { read: "Read only", read_write: "Read & write" } as const;

/** Settings → Agent access (FR-AGT-1): create (shown once), list and revoke personal access tokens. */
export function AgentTokens({ tokens, appUrl }: { tokens: TokenRow[]; appUrl: string }) {
  const [optimistic, markRevoked] = useOptimistic(tokens, (state: TokenRow[], id: string) =>
    state.map((t) => (t.id === id ? { ...t, state: "revoked" as const } : t)),
  );
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);

  function revoke(token: TokenRow) {
    if (confirming !== token.id) {
      setConfirming(token.id);
      return;
    }
    setConfirming(null);
    startTransition(async () => {
      markRevoked(token.id);
      const result = await revokeApiToken(token.id);
      if (result.ok) toast.success(`Revoked “${token.name}”`);
      else toast.error(result.error);
    });
  }

  return (
    <div className="flex flex-col gap-4 lg:max-w-2xl">
      <Button className="h-11 self-start px-4" onClick={() => setOpen(true)}>
        <Plus aria-hidden /> New token
      </Button>
      {optimistic.length === 0 ? (
        <EmptyState
          icon={KeyRound}
          title="No tokens yet"
          description="Create one to connect Claude Code or a script. You see the token once, so copy it straight away."
        />
      ) : (
        <ul className="flex flex-col gap-2" aria-label="Tokens">
          {optimistic.map((t) => (
            <li key={t.id} className="flex flex-col gap-2 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="truncate font-medium">{t.name}</span>
                <Badge variant={t.scope === "read_write" ? "default" : "secondary"}>{SCOPE_LABEL[t.scope]}</Badge>
                {t.state !== "active" && (
                  <Badge variant="destructive">{t.state === "revoked" ? "Revoked" : "Expired"}</Badge>
                )}
              </div>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm text-muted-foreground">
                <dt>Token</dt>
                <dd className="font-mono">{t.prefix}…</dd>
                <dt>Created</dt>
                <dd>{t.created}</dd>
                <dt>Last used</dt>
                <dd>{t.lastUsed}</dd>
                <dt>Expires</dt>
                <dd>{t.expires}</dd>
              </dl>
              {t.state === "active" && (
                <Button
                  variant="destructive"
                  className="h-11 self-start px-4"
                  onClick={() => revoke(t)}
                  onBlur={() => setConfirming((c) => (c === t.id ? null : c))}
                >
                  {confirming === t.id ? "Tap again to revoke" : "Revoke"}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="bottom"
          className="mx-auto w-full max-w-lg overflow-y-auto rounded-t-2xl pb-[max(1rem,env(safe-area-inset-bottom))]"
          style={{
            bottom: "var(--keyboard-inset, 0px)",
            maxHeight: "calc(100dvh - var(--keyboard-inset, 0px) - 2rem)",
          }}
        >
          {open && <CreateTokenSheet appUrl={appUrl} onDone={() => setOpen(false)} />}
        </SheetContent>
      </Sheet>
    </div>
  );
}

function CreateTokenSheet({ appUrl, onDone }: { appUrl: string; onDone: () => void }) {
  const [name, setName] = useState("");
  const [scope, setScope] = useState<"read" | "read_write">("read_write");
  const [expiry, setExpiry] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const [created, setCreated] = useState<string | null>(null);

  async function submit() {
    const input = { name, scope, expires_in_days: expiry ? Number(expiry) : null };
    const parsed = createTokenSchema.safeParse(input);
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setPending(true);
    try {
      const result = await createApiToken(input);
      if (result.ok) {
        setErrors({});
        setCreated(result.data.token);
      } else {
        setErrors(result.fieldErrors ?? {});
        toast.error(result.error);
      }
    } finally {
      setPending(false);
    }
  }

  if (created) {
    const command = `claude mcp add --transport http daylog ${appUrl}/api/mcp --header "Authorization: Bearer ${created}"`;
    return (
      <>
        <SheetHeader className="pb-0">
          <SheetTitle>Copy your token now</SheetTitle>
          <SheetDescription>
            It is shown only once. Daylog stores just a hash, so it can’t show it again.
          </SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-4 px-4">
          <CopyBlock label="Token" value={created} testId="new-token" />
          <CopyBlock label="Add to Claude Code" value={command} />
          <p className="text-sm text-muted-foreground">
            REST: <span className="font-mono">POST {appUrl}/api/v1/&lt;tool&gt;</span> with the same header. Spec:{" "}
            <span className="font-mono">/api/v1/openapi.json</span>
          </p>
          <Button className="h-11" onClick={onDone}>
            Done
          </Button>
        </div>
      </>
    );
  }

  return (
    <>
      <SheetHeader className="pb-0">
        <SheetTitle>New token</SheetTitle>
        <SheetDescription>Name it after where it will be used.</SheetDescription>
      </SheetHeader>
      <form
        className="flex flex-col gap-4 px-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Field id="token-name" label="Name" error={errors.name}>
          <TextInput
            id="token-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Claude Code on laptop"
            autoFocus
            maxLength={60}
          />
        </Field>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1.5 text-sm font-medium">Access</legend>
          {(["read_write", "read"] as const).map((s) => (
            <label
              key={s}
              className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 ring-1 ring-foreground/10 has-checked:ring-2 has-checked:ring-primary"
            >
              <input
                type="radio"
                name="token-scope"
                value={s}
                checked={scope === s}
                onChange={() => setScope(s)}
                className="size-4 accent-primary"
              />
              <span className="flex flex-col py-2">
                <span className="text-base">{SCOPE_LABEL[s]}</span>
                <span className="text-xs text-muted-foreground">
                  {s === "read" ? "Can look things up, cannot change anything." : "Can log, plan and edit your data."}
                </span>
              </span>
            </label>
          ))}
        </fieldset>
        <Field id="token-expiry" label="Expires" error={errors.expires_in_days}>
          <NativeSelect id="token-expiry" value={expiry} onChange={(e) => setExpiry(e.target.value)}>
            <option value="">Never</option>
            {TOKEN_EXPIRY_DAYS.map((d) => (
              <option key={d} value={d}>
                In {d} days
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Button type="submit" className="h-11" disabled={pending}>
          Create token
        </Button>
      </form>
    </>
  );
}

function CopyBlock({ label, value, testId }: { label: string; value: string; testId?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      <div className="flex items-start gap-2">
        <code
          data-testid={testId}
          className="min-w-0 flex-1 rounded-lg bg-muted px-3 py-2.5 font-mono text-sm break-all select-all"
        >
          {value}
        </code>
        <Button
          variant="outline"
          className="size-11 shrink-0"
          aria-label={`Copy ${label.toLowerCase()}`}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value);
              setCopied(true);
              toast.success("Copied");
            } catch {
              toast.error("Copy failed. Select the text and copy it by hand.");
            }
          }}
        >
          {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
        </Button>
      </div>
    </div>
  );
}
