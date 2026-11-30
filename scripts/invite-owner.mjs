// One-off: invite OWNER_EMAIL if no such user exists. Reads .env.local; never prints secrets.
// Usage: node --env-file=.env.local scripts/invite-owner.mjs <app-url>
import { createClient } from "@supabase/supabase-js";

const { NEXT_PUBLIC_SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key, OWNER_EMAIL: email } = process.env;
const appUrl = process.argv[2];
if (!url || !key || !email || !appUrl) throw new Error("Missing env or app URL argument");

const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const { data, error } = await admin.auth.admin.listUsers({ perPage: 1000 });
if (error) throw new Error(`listUsers failed: ${error.message}`);
const existing = data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
if (existing) {
  console.log(`Owner already exists (confirmed: ${Boolean(existing.email_confirmed_at)}). No invite sent.`);
  process.exit(0);
}

const invite = await admin.auth.admin.inviteUserByEmail(email, { redirectTo: `${appUrl}/auth/callback` });
if (invite.error) throw new Error(`invite failed: ${invite.error.message}`);
console.log(`Invite sent. Users in project: ${data.users.length + 1}.`);
