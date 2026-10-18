import type { Metadata } from "next";
import { Suspense } from "react";
import { requireUserPage } from "@/server/auth/session";
import { listAddresses } from "@/server/addresses/address.service";
import { AccountHeading, AccountSkeleton } from "@/components/account/account-ui";
import { AddressBook } from "@/components/account/address-book";

export const metadata: Metadata = { title: "Addresses", robots: { index: false } };

async function Addresses() {
  const user = await requireUserPage("/account/addresses");
  const addresses = await listAddresses(user.id);
  return (
    <>
      <AccountHeading title="Addresses" description="Past orders keep the address they were shipped to, even if you edit or delete it here." />
      <AddressBook initial={addresses} />
    </>
  );
}

export default function AddressesPage() {
  return (
    <Suspense fallback={<AccountSkeleton />}>
      <Addresses />
    </Suspense>
  );
}
