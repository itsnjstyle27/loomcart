import type { Route } from "next";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireUserPage } from "@/server/auth/session";
import { getOrderForUser } from "@/server/orders/order.service";
import { NotFoundError } from "@/server/errors";
import { AccountSkeleton, StatusPill } from "@/components/account/account-ui";
import { OrderTimeline } from "@/components/account/order-timeline";
import { CancelOrderButton } from "@/components/account/cancel-order-button";
import { SmartImage } from "@/components/ui/smart-image";
import { formatMoney } from "@/shared/money";
import { formatDate, formatDateTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Order details", robots: { index: false } };

async function OrderDetail({ orderNumber }: { orderNumber: string }) {
  const user = await requireUserPage(`/account/orders/${orderNumber}`);
  const order = await getOrderForUser(user.id, orderNumber).catch((error: unknown) => {
    if (error instanceof NotFoundError) notFound();
    throw error;
  });
  const address = order.shippingAddress;
  return (
    <article data-testid="order-detail">
      <Link href="/account/orders" className="text-xs text-muted hover:text-ink">
        ← All orders
      </Link>
      <div className="mt-4 mb-10 flex flex-wrap items-end justify-between gap-4 border-b border-line pb-6">
        <div>
          <h1 className="display text-4xl sm:text-5xl">Order {order.orderNumber}</h1>
          <p className="mt-2 text-sm text-muted">Placed {formatDateTime(order.placedAt)}</p>
        </div>
        <StatusPill status={order.status} label={order.statusLabel} />
      </div>

      <div className="grid gap-12 xl:grid-cols-[1fr_20rem]">
        <div>
          <section aria-labelledby="tracking" className="mb-12">
            <h2 id="tracking" className="mb-6 text-xs font-medium tracking-[0.14em] uppercase">
              Tracking
            </h2>
            <OrderTimeline status={order.status} timeline={order.timeline} />
            {order.tracking ? (
              <p className="mt-6 text-sm">
                Shipped with <strong className="font-medium">{order.tracking.carrier}</strong> · Tracking number <span className="font-mono">{order.tracking.number}</span>
              </p>
            ) : null}
            {order.status === "PENDING_PAYMENT" && order.reservationExpiresAt ? (
              <p className="mt-6 text-sm text-warning">Awaiting payment. Items are held until {formatDateTime(order.reservationExpiresAt)}.</p>
            ) : null}
          </section>

          <section aria-labelledby="items">
            <h2 id="items" className="mb-4 text-xs font-medium tracking-[0.14em] uppercase">
              Items
            </h2>
            <ul className="divide-y divide-line border-y border-line">
              {order.items.map((item) => (
                <li key={item.id} className="flex gap-4 py-5">
                  <Link href={`/products/${item.productSlug}` as Route} className="relative h-28 w-22 shrink-0 overflow-hidden bg-sand">
                    {item.imageUrl ? <SmartImage src={item.imageUrl} alt={item.productName} fill sizes="88px" className="object-cover" /> : null}
                  </Link>
                  <div className="flex flex-1 flex-wrap justify-between gap-3 text-sm">
                    <div>
                      <p className="eyebrow">{item.brandName}</p>
                      <p className="mt-1">{item.productName}</p>
                      <p className="mt-1 text-xs text-muted">
                        {item.colorName} · {item.size} · SKU {item.sku}
                      </p>
                      <p className="mt-1 text-xs text-muted">
                        {item.quantity} × {formatMoney(item.unitPriceMinor)}
                        {item.discountMinor > 0 ? ` · −${formatMoney(item.discountMinor)} promo` : ""} · GST {item.taxRateBps / 100}% ({formatMoney(item.taxMinor)} incl.)
                      </p>
                    </div>
                    <p className="tabular-nums">{formatMoney(item.lineTotalMinor)}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <aside className="space-y-8 text-sm">
          <div className="bg-canvas p-6">
            <h2 className="mb-4 text-xs font-medium tracking-[0.14em] uppercase">Summary</h2>
            <dl className="space-y-2">
              <div className="flex justify-between">
                <dt className="text-muted">Subtotal</dt>
                <dd className="tabular-nums">{formatMoney(order.subtotalMinor)}</dd>
              </div>
              {order.discountMinor > 0 ? (
                <div className="flex justify-between text-accent">
                  <dt>Discount {order.couponCode ? `(${order.couponCode})` : ""}</dt>
                  <dd className="tabular-nums">−{formatMoney(order.discountMinor)}</dd>
                </div>
              ) : null}
              <div className="flex justify-between">
                <dt className="text-muted">{order.shippingMethodName}</dt>
                <dd className="tabular-nums">{order.shippingMinor === 0 ? "Free" : formatMoney(order.shippingMinor)}</dd>
              </div>
              <div className="flex justify-between border-t border-line pt-3 text-base">
                <dt>Total</dt>
                <dd className="tabular-nums">{formatMoney(order.totalMinor)}</dd>
              </div>
              <p className="text-right text-xs text-muted">Includes GST of {formatMoney(order.taxMinor)}</p>
            </dl>
          </div>
          <div>
            <h2 className="mb-2 text-xs font-medium tracking-[0.14em] uppercase">Delivery address</h2>
            <p className="leading-relaxed text-ink-soft">
              {address.fullName}
              <br />
              {address.line1}
              {address.line2 ? <>, {address.line2}</> : null}
              {address.landmark ? (
                <>
                  <br />
                  Near {address.landmark}
                </>
              ) : null}
              <br />
              {address.city}, {address.state} {address.postalCode}
              <br />
              +91 {address.phone}
            </p>
          </div>
          <div>
            <h2 className="mb-2 text-xs font-medium tracking-[0.14em] uppercase">Payment</h2>
            <p className="text-ink-soft">
              {order.payment ? `${order.payment.instrumentLabel ?? order.payment.method ?? ""} · ${order.payment.status.toLowerCase().replaceAll("_", " ")}` : "Not paid"}
            </p>
            {order.refunds.map((refund) => (
              <p key={refund.createdAt} className="mt-1 text-xs text-muted">
                Refund {formatMoney(refund.amountMinor)} · {refund.status.toLowerCase()} · {formatDate(refund.createdAt)}
              </p>
            ))}
          </div>
          {order.canCancel ? <CancelOrderButton orderNumber={order.orderNumber} paid={order.status !== "PENDING_PAYMENT"} totalMinor={order.totalMinor} /> : null}
        </aside>
      </div>
    </article>
  );
}

export default function OrderPage({ params }: PageProps<"/account/orders/[orderNumber]">) {
  return (
    <Suspense fallback={<AccountSkeleton />}>
      {params.then(({ orderNumber }) => (
        <OrderDetail orderNumber={orderNumber} />
      ))}
    </Suspense>
  );
}
