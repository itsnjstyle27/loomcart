import type { Route } from "next";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Package } from "lucide-react";
import { requireUserPage } from "@/server/auth/session";
import { listOrdersForUser } from "@/server/orders/order.service";
import { AccountHeading, AccountSkeleton, StatusPill } from "@/components/account/account-ui";
import { EmptyState } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { SmartImage } from "@/components/ui/smart-image";
import { formatMoney } from "@/shared/money";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Orders", robots: { index: false } };

async function Orders({ page }: { page: number }) {
  const user = await requireUserPage("/account/orders");
  const result = await listOrdersForUser(user.id, page);
  return (
    <>
      <AccountHeading title="Orders" description={`${result.total} order${result.total === 1 ? "" : "s"}`} />
      {result.orders.length === 0 ? (
        <EmptyState
          icon={<Package />}
          title="No orders yet"
          description="When you place an order, you can track it here."
          action={
            <Button asChild>
              <Link href="/products">Start shopping</Link>
            </Button>
          }
        />
      ) : (
        <ul className="space-y-4" data-testid="order-list">
          {result.orders.map((order) => (
            <li key={order.id}>
              <Link href={`/account/orders/${order.orderNumber}` as Route} className="block border border-line bg-canvas p-5 transition-colors hover:border-ink sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-mono text-sm">{order.orderNumber}</p>
                    <p className="mt-1 text-xs text-muted">Placed {formatDate(order.placedAt)}</p>
                  </div>
                  <StatusPill status={order.status} label={order.statusLabel} />
                </div>
                <div className="mt-5 flex items-end justify-between gap-4">
                  <div className="flex gap-2">
                    {order.previewImages.map((image) => (
                      <span key={image} className="relative h-20 w-16 overflow-hidden bg-sand">
                        <SmartImage src={image} alt="" fill sizes="64px" className="object-cover" />
                      </span>
                    ))}
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-muted">
                      {order.itemCount} item{order.itemCount === 1 ? "" : "s"}
                    </p>
                    <p className="text-base tabular-nums">{formatMoney(order.totalMinor)}</p>
                  </div>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {result.pageCount > 1 ? (
        <nav aria-label="Pagination" className="mt-8 flex justify-between text-sm">
          {page > 1 ? <Link href={`/account/orders?page=${page - 1}` as Route}>← Newer</Link> : <span />}
          {page < result.pageCount ? <Link href={`/account/orders?page=${page + 1}` as Route}>Older →</Link> : null}
        </nav>
      ) : null}
    </>
  );
}

export default function OrdersPage({ searchParams }: PageProps<"/account/orders">) {
  return (
    <Suspense fallback={<AccountSkeleton />}>
      {searchParams.then((params) => (
        <Orders page={Math.max(1, Number(params.page) || 1)} />
      ))}
    </Suspense>
  );
}
