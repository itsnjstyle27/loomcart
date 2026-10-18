import type { Metadata } from "next";
import { Suspense } from "react";
import { requireUserPage } from "@/server/auth/session";
import { AccountHeading, AccountSkeleton } from "@/components/account/account-ui";
import { ProfileForm } from "@/components/account/account-forms";

export const metadata: Metadata = { title: "Profile", robots: { index: false } };

async function Profile() {
  const user = await requireUserPage("/account/profile");
  return (
    <>
      <AccountHeading title="Profile" />
      <ProfileForm name={user.name} email={user.email} verified={user.emailVerified} />
    </>
  );
}

export default function ProfilePage() {
  return (
    <Suspense fallback={<AccountSkeleton />}>
      <Profile />
    </Suspense>
  );
}
