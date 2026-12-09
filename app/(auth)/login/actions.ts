"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { z } from "zod";
import "@/lib/zod-config";
import { createClient } from "@/lib/supabase/server";
import { isOwnerEmail } from "@/lib/auth";

export type LoginState = { error?: string; message?: string };

const passwordSchema = z.object({
  email: z.email("Enter a valid email"),
  password: z.string().min(1, "Enter your password"),
});

const magicSchema = z.object({ email: z.email("Enter a valid email") });

const GENERIC_ERROR = "Email or password is incorrect.";

export async function signInWithPassword(_: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = passwordSchema.safeParse({ email: formData.get("email"), password: formData.get("password") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  if (!isOwnerEmail(parsed.data.email, process.env.OWNER_EMAIL)) return { error: GENERIC_ERROR };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) return { error: GENERIC_ERROR };
  redirect("/");
}

export async function sendMagicLink(_: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = magicSchema.safeParse({ email: formData.get("email") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  const sentMessage = "If that address can sign in, a link is on its way.";
  // Same response either way so the form never reveals which email is the owner.
  if (!isOwnerEmail(parsed.data.email, process.env.OWNER_EMAIL)) return { message: sentMessage };

  const origin = (await headers()).get("origin") ?? process.env.NEXT_PUBLIC_APP_URL;
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email: parsed.data.email,
    options: { shouldCreateUser: false, emailRedirectTo: `${origin}/auth/confirm` },
  });
  if (error) return { error: "Could not send the link. Try again in a minute." };
  return { message: sentMessage };
}
