import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { ProfileForm } from "@/components/settings/profile-form";
import { Skeleton } from "@/components/ui/skeleton";
import { getUserContext } from "@/lib/services/context";
import { getPhotoAiStatus } from "@/lib/services/photo-ai";
import { getProfile } from "@/lib/services/profile";
import { PhotoAiSetting } from "@/components/settings/photo-ai-setting";
import { BackToSettings } from "../back-link";

export const metadata: Metadata = { title: "Profile and targets" };

export default function ProfilePage() {
  return (
    <>
      <BackToSettings />
      <PageHeader title="Profile and targets" />
      <Suspense fallback={<Skeleton className="h-96 max-w-xl rounded-xl" />}>
        <Profile />
      </Suspense>
    </>
  );
}

async function Profile() {
  const ctx = await getUserContext();
  const [profile, photoAi] = await Promise.all([getProfile(ctx), getPhotoAiStatus(ctx)]);
  const timeZones = Intl.supportedValuesOf("timeZone");
  return (
    <div className="flex flex-col gap-10">
      <ProfileForm profile={profile} timeZones={timeZones} />
      <PhotoAiSetting configured={photoAi.configured} enabled={profile.photo_ai_enabled} />
    </div>
  );
}
