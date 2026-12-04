"use client";

import { useState } from "react";
import { toast } from "sonner";
import { setPhotoAiEnabledAction } from "@/components/offline/actions";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

/** Settings → Profile: the on/off switch and privacy note for meal photo suggestions (FR-FOOD-8). */
export function PhotoAiSetting({ configured, enabled }: { configured: boolean; enabled: boolean }) {
  const [on, setOn] = useState(enabled);
  const [pending, setPending] = useState(false);

  async function change(next: boolean) {
    setOn(next);
    setPending(true);
    try {
      const result = await setPhotoAiEnabledAction(next);
      if (!result.ok) {
        setOn(!next);
        toast.error(result.error);
      } else toast.success(next ? "Photo suggestions on" : "Photo suggestions off");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="flex max-w-xl flex-col gap-2" aria-labelledby="photo-ai">
      <h2 id="photo-ai" className="text-base font-semibold">
        Meal photo suggestions
      </h2>
      <div className="flex min-h-11 items-center justify-between gap-4">
        <Label htmlFor="photo-ai-switch" className="leading-snug">
          Suggest items from meal photos
        </Label>
        <Switch
          id="photo-ai-switch"
          checked={configured && on}
          disabled={!configured || pending}
          onCheckedChange={(v) => void change(v)}
        />
      </div>
      <p className="text-sm text-muted-foreground">
        Photo suggestions use Google Gemini&apos;s free tier; photos are sent to Google. Nothing is added until you
        confirm, and logging by hand always works.
        {!configured && " Not set up on this server yet (GEMINI_API_KEY is missing)."}
      </p>
    </section>
  );
}
