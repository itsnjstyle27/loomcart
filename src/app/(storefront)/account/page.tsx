import type { Route } from "next";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireUserPage } from "@/server/auth/session";
import { listOrdersForUser } from "@/server/orders/order.service";
import { getProfileSummary } from "@/server/personalization/preference.service";
import { AccountHeading, AccountSkeleton, CardLink, StatusPill } from "@/components/account/account-ui";
import { VerifyEmailBanner } from "@/components/account/verify-email-banner";
import { RecommendationSection, RailSkeleton } from "@/components/recommendations/recommendation-section";
import { SmartImage } from "@/components/ui/smart-image";
import { formatMoney } from "@/shared/money";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Your account", robots: { index: false } };

async function Overview() {
  const user = await requireUserPage("/account");
  const [orders, profile] = await Promise.all([listOrdersForUser(user.id), getProfileSummary(user.id)]);
  return (
    <>
      <AccountHeading title={`Hello, ${user.name.split(" ")[0]}`} description={user.email} />
      {!user.emailVerified ? <VerifyEmailBanner /> : null}

      <section aria-labelledby="recent-orders" className="mb-14">
        <div className="mb-5 flex items-end justify-between">
          <h2 id="recent-orders" className="text-xs font-medium tracking-[0.14em] uppercase">
            Recent orders
          </h2>
          <Link href="/account/orders" className="text-xs underline underline-offset-4">
            View all
          </Link>
        </div>
        {orders.orders.length === 0 ? (
          <p className="text-sm text-muted">No orders yet. Your first one will show up here.</p>
        ) : (
          <ul className="divide-y divide-line border-y border-line">
            {orders.orders.slice(0, 3).map((order) => (
              <li key={order.id}>
                <Link href={`/account/orders/${order.orderNumber}` as Route} className="flex flex-wrap items-center gap-4 py-5 transition-colors hover:bg-canvas sm:flex-nowrap">
                  <div className="flex -space-x-3">
                    {order.previewImages.slice(0, 3).map((image) => (
                      <span key={image} className="relative size-14 overflow-hidden border-2 border-paper bg-sand">
                        <SmartImage src={image} alt="" fill sizes="56px" className="object-cover" />
                      </span>
                    ))}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-mono text-xs">{order.orderNumber}</p>
                    <p className="mt-1 text-xs text-muted">
                      {formatDate(order.placedAt)} · {order.itemCount} item{order.itemCount === 1 ? "" : "s"}
                    </p>
                  </div>
                  <StatusPill status={order.status} label={order.statusLabel} />
                  <p className="w-24 text-right text-sm tabular-nums">{formatMoney(order.totalMinor)}</p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <CardLink href="/account/preferences" title="Your style profile" body={profile?.topStyles.length ? `Leaning ${profile.topStyles.slice(0, 2).join(" & ")}` : "Builds as you browse"} />
        <CardLink href="/account/addresses" title="Addresses" body="Manage where we deliver" />
        <CardLink href="/account/security" title="Security" body="Password and signed-in devices" />
      </div>
    </>
  );
}

export default function AccountPage() {
  return (
    <>
      <Suspense fallback={<AccountSkeleton />}>
        <Overview />
      </Suspense>
      <div className="-mx-4 sm:-mx-6 lg:mx-0 [&_.container-page]:px-0">
        <Suspense fallback={<RailSkeleton title="Picked for you" />}>
          <RecommendationSection surface="ACCOUNT" title="Picked for you" eyebrow="Based on your activity" limit={8} />
        </Suspense>
      </div>
    </>
  );
}
