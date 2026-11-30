import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { ProfileForm } from "@/components/settings/profile-form";
import { Skeleton } from "@/components/ui/skeleton";
import { getUserContext } from "@/lib/services/context";
import { getProfile } from "@/lib/services/profile";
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
  const profile = await getProfile(ctx);
  const timeZones = Intl.supportedValuesOf("timeZone");
  return <ProfileForm profile={profile} timeZones={timeZones} />;
}
