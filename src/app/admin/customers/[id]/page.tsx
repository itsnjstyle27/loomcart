import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { ArrowLeft } from "lucide-react";
import { requireAdminPage } from "@/server/auth/session";
import { getCustomerDetail } from "@/server/admin/customer-admin.service";
import { isAppError } from "@/server/errors";
import { AdminSkeleton, DataTable, Num, Panel, StatTile, percent } from "@/components/admin/admin-ui";
import { CustomerStatusForm } from "@/components/admin/customer-status-form";
import { StatusPill } from "@/components/account/account-ui";
import { Badge } from "@/components/ui/misc";
import { formatMoney } from "@/shared/money";
import { formatDate, formatDateTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Customer" };

const eventLabels: Record<string, string> = {
  PRODUCT_VIEW: "Viewed",
  PRODUCT_CLICK: "Clicked",
  WISHLIST_ADD: "Saved",
  WISHLIST_REMOVE: "Unsaved",
  CART_ADD: "Added to bag",
  CART_REMOVE: "Removed from bag",
  PURCHASE: "Bought",
  SEARCH: "Searched",
  CATEGORY_VIEW: "Browsed category",
  BRAND_VIEW: "Browsed brand",
  RECOMMENDATION_IMPRESSION: "Saw recommendation",
  RECOMMENDATION_CLICK: "Opened recommendation",
};

const pretty = (slug: string) => slug.replaceAll("-", " ");

export default function AdminCustomerPage({ params }: PageProps<"/admin/customers/[id]">) {
  return <Suspense fallback={<AdminSkeleton />}>{params.then(({ id }) => <Customer id={id} />)}</Suspense>;
}

async function Customer({ id }: { id: string }) {
  const admin = await requireAdminPage();
  if (!z.uuid().safeParse(id).success) notFound();
  const customer = await getCustomerDetail(id).catch((error: unknown) => {
    if (isAppError(error) && error.status === 404) notFound();
    throw error;
  });
  const profile = customer.profile;

  return (
    <>
      <Link href="/admin/customers" className="inline-flex items-center gap-1.5 text-xs text-muted hover:text-ink">
        <ArrowLeft className="size-3.5" aria-hidden /> Customers
      </Link>
      <div className="mt-4 mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="display text-4xl sm:text-5xl">{customer.name}</h1>
          <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted">
            {customer.email}
            {customer.emailVerifiedAt ? <Badge tone="success">Verified</Badge> : <Badge tone="outline">Unverified</Badge>}
            {customer.status === "SUSPENDED" ? <Badge tone="danger">Suspended</Badge> : null}
            {customer.role === "ADMIN" ? <Badge tone="ink">Staff</Badge> : null}
          </p>
          <p className="mt-1 text-xs text-muted">
            Joined {formatDate(customer.createdAt)} · last sign-in {customer.lastLoginAt ? formatDateTime(customer.lastLoginAt) : "never"} · {customer.activeSessions} active session{customer.activeSessions === 1 ? "" : "s"}
          </p>
        </div>
      </div>

      <div className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Lifetime value" value={formatMoney(customer.stats.lifetimeValueMinor)} hint={`${customer.stats.paidOrders} paid order${customer.stats.paidOrders === 1 ? "" : "s"}`} />
        <StatTile label="Average order" value={customer.stats.averageOrderMinor ? formatMoney(customer.stats.averageOrderMinor) : "—"} />
        <StatTile label="Wishlist" value={String(customer.stats.wishlist)} hint={`${customer.stats.recentlyViewed} recently viewed`} />
        <StatTile label="Reviews" value={String(customer.stats.reviews)} />
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_22rem]">
        <div className="min-w-0 space-y-4">
          <Panel title="Orders" bodyClassName="p-0">
            {customer.orders.length === 0 ? (
              <p className="px-5 py-10 text-center text-sm text-muted">No orders yet.</p>
            ) : (
              <DataTable caption="Customer orders">
                <thead>
                  <tr>
                    <th scope="col">Order</th>
                    <th scope="col">Placed</th>
                    <th scope="col">Status</th>
                    <th scope="col" className="text-right!">
                      Items
                    </th>
                    <th scope="col" className="text-right!">
                      Total
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {customer.orders.map((order) => (
                    <tr key={order.id}>
                      <td>
                        <Link href={`/admin/orders/${order.orderNumber}` as Route} className="font-mono text-xs hover:underline">
                          {order.orderNumber}
                        </Link>
                      </td>
                      <td className="text-muted">{formatDateTime(order.createdAt)}</td>
                      <td>
                        <StatusPill status={order.status} label={order.statusLabel} />
                      </td>
                      <td className="text-right">
                        <Num>{order.itemCount}</Num>
                      </td>
                      <td className="text-right">
                        <Num>{formatMoney(order.totalMinor)}</Num>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
            )}
          </Panel>

          <Panel title="Style profile" description="Derived from behaviour with recency decay; drives this customer's recommendations.">
            {profile ? (
              <div className="grid gap-5 sm:grid-cols-2">
                <ProfileList label="Categories" items={profile.topCategories.map(pretty)} />
                <ProfileList label="Brands" items={profile.topBrands.map(pretty)} />
                <ProfileList label="Styles" items={profile.topStyles.map(pretty)} />
                <ProfileList label="Colours" items={profile.topColors.map(pretty)} />
                <ProfileList label="Sizes" items={profile.topSizes} />
                <div>
                  <p className="mb-2 text-xs text-muted">Signal</p>
                  <p className="text-sm">
                    {profile.priceCenterMinor ? `Typically around ${formatMoney(profile.priceCenterMinor)}` : "No price preference yet"}
                    <span className="block text-xs text-muted">
                      {profile.eventCount} events · confidence {percent(profile.confidence, 0)} · updated {formatDateTime(profile.updatedAt)}
                    </span>
                  </p>
                </div>
              </div>
            ) : (
              <p className="text-sm text-muted">No profile yet: recommendations use trending items until this customer browses.</p>
            )}
          </Panel>

          <Panel title="Recent activity" bodyClassName="p-0">
            {customer.recentEvents.length === 0 ? (
              <p className="px-5 py-10 text-center text-sm text-muted">No tracked activity.</p>
            ) : (
              <ol>
                {customer.recentEvents.map((event) => (
                  <li key={event.id} className="flex flex-wrap items-baseline justify-between gap-2 border-t border-line px-5 py-2.5 text-sm first:border-t-0">
                    <span>
                      <span className="text-muted">{eventLabels[event.type] ?? event.type}</span>{" "}
                      {event.product ? (
                        <Link href={`/products/${event.product.slug}` as Route} className="hover:underline">
                          {event.product.name}
                        </Link>
                      ) : event.query ? (
                        <span>“{event.query}”</span>
                      ) : null}
                    </span>
                    <span className="text-xs text-muted">{formatDateTime(event.occurredAt)}</span>
                  </li>
                ))}
              </ol>
            )}
          </Panel>
        </div>

        <div className="min-w-0 space-y-4">
          <Panel title="Account">
            {customer.role !== "CUSTOMER" ? (
              <p className="text-sm text-muted">Staff accounts are managed separately.</p>
            ) : customer.id === admin.id ? (
              <p className="text-sm text-muted">You cannot change your own account here.</p>
            ) : (
              <CustomerStatusForm customerId={customer.id} status={customer.status} />
            )}
          </Panel>
          <Panel title="Addresses" bodyClassName="p-0">
            {customer.addresses.length === 0 ? (
              <p className="px-5 py-6 text-sm text-muted">No saved addresses.</p>
            ) : (
              <ul>
                {customer.addresses.map((address) => (
                  <li key={address.id} className="border-t border-line px-5 py-4 text-sm first:border-t-0">
                    <p className="flex items-center gap-2 font-medium">
                      {address.label ?? address.fullName}
                      {address.isDefault ? <Badge>Default</Badge> : null}
                    </p>
                    <p className="mt-1 text-muted">
                      {address.line1}
                      {address.line2 ? `, ${address.line2}` : ""}, {address.city}, {address.state} {address.postalCode}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}

function ProfileList({ label, items }: { label: string; items: string[] }) {
  return (
    <div>
      <p className="mb-2 text-xs text-muted">{label}</p>
      {items.length ? (
        <ul className="flex flex-wrap gap-1.5">
          {items.slice(0, 6).map((item, index) => (
            <li key={item} className={index === 0 ? "bg-ink px-2 py-1 text-xs text-paper capitalize" : "bg-sand px-2 py-1 text-xs capitalize"}>
              {item}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-faint">—</p>
      )}
    </div>
  );
}
