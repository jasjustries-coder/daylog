"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

/**
 * Admin-sent invites use Supabase's default email, which returns the session in the URL fragment
 * (#access_token=…&type=invite). The fragment never reaches the server, so it is read here.
 */
export function CallbackHandler() {
  const router = useRouter();

  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.slice(1));
    const accessToken = params.get("access_token");
    const refreshToken = params.get("refresh_token");
    const type = params.get("type");
    history.replaceState(null, "", window.location.pathname);

    if (!accessToken || !refreshToken) {
      router.replace("/login?error=link_invalid");
      return;
    }
    createClient()
      .auth.setSession({ access_token: accessToken, refresh_token: refreshToken })
      .then(({ error }) => {
        if (error) router.replace("/login?error=link_invalid");
        else router.replace(type === "invite" || type === "recovery" ? "/auth/set-password" : "/");
      });
  }, [router]);

  return null;
}
