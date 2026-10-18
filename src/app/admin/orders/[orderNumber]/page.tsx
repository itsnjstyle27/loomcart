import type { Metadata, Route } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { requireAdminPage } from "@/server/auth/session";
import { getOrderForAdmin } from "@/server/orders/order.service";
import { isAppError } from "@/server/errors";
import { notFound } from "next/navigation";
import { AdminSkeleton, DataTable, Num, Panel } from "@/components/admin/admin-ui";
import { FulfilmentForm, RefundDialog } from "@/components/admin/order-actions";
import { StatusPill } from "@/components/account/account-ui";
import { OrderTimeline } from "@/components/account/order-timeline";
import { SmartImage } from "@/components/ui/smart-image";
import { formatMoney } from "@/shared/money";
import { formatDateTime } from "@/lib/utils";

export async function generateMetadata({ params }: PageProps<"/admin/orders/[orderNumber]">): Promise<Metadata> {
  const { orderNumber } = await params;
  return { title: `Order ${orderNumber.slice(0, 20)}` };
}

export default function AdminOrderPage({ params }: PageProps<"/admin/orders/[orderNumber]">) {
  return <Suspense fallback={<AdminSkeleton />}>{params.then(({ orderNumber }) => <OrderDetail orderNumber={orderNumber} />)}</Suspense>;
}

async function OrderDetail({ orderNumber }: { orderNumber: string }) {
  await requireAdminPage();
  const result = await getOrderForAdmin(orderNumber.toUpperCase()).catch((error: unknown) => {
    if (isAppError(error) && error.status === 404) notFound();
    throw error;
  });
  const { detail: order } = result;
  const address = order.shippingAddress;
  const shipped = ["SHIPPED", "DELIVERED"].includes(order.status);

  return (
    <>
      <Link href="/admin/orders" className="inline-flex items-center gap-1.5 text-xs text-muted hover:text-ink">
        <ArrowLeft className="size-3.5" aria-hidden /> Orders
      </Link>
      <div className="mt-4 mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-mono text-2xl sm:text-3xl">{order.orderNumber}</h1>
          <p className="mt-2 text-sm text-muted">
            Placed {formatDateTime(order.placedAt)} by{" "}
            {result.userId ? (
              <Link href={`/admin/customers/${result.userId}` as Route} className="text-ink underline underline-offset-4">
                {order.customerName}
              </Link>
            ) : (
              order.customerName
            )}{" "}
            · {order.customerEmail}
          </p>
        </div>
        <StatusPill status={order.status} label={order.statusLabel} />
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_22rem]">
        <div className="min-w-0 space-y-4">
          <Panel title="Items" bodyClassName="p-0">
            <DataTable caption="Order items">
              <thead>
                <tr>
                  <th scope="col">Item</th>
                  <th scope="col">SKU</th>
                  <th scope="col" className="text-right!">Qty</th>
                  <th scope="col" className="text-right!">GST</th>
                  <th scope="col" className="text-right!">Total</th>
                </tr>
              </thead>
              <tbody>
                {order.items.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <div className="flex items-center gap-3">
                        <span className="relative h-14 w-11 shrink-0 overflow-hidden bg-sand">{item.imageUrl ? <SmartImage src={item.imageUrl} alt="" fill sizes="44px" className="object-cover" /> : null}</span>
                        <span>
                          <span className="block">{item.productName}</span>
                          <span className="block text-xs text-muted">
                            {item.brandName} · {item.colorName} · {item.size} · {formatMoney(item.unitPriceMinor)} each
                          </span>
                        </span>
                      </div>
                    </td>
                    <td className="font-mono text-xs">{item.sku}</td>
                    <td className="text-right">
                      <Num>{item.quantity}</Num>
                    </td>
                    <td className="text-right text-xs text-muted">
                      <Num>
                        {item.taxRateBps / 100}% · {formatMoney(item.taxMinor)}
                      </Num>
                    </td>
                    <td className="text-right">
                      <Num>{formatMoney(item.lineTotalMinor)}</Num>
                      {item.discountMinor ? <span className="block text-xs text-muted">−{formatMoney(item.discountMinor)}</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
            <dl className="ml-auto max-w-xs space-y-1.5 border-t border-line px-5 py-4 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted">Subtotal</dt>
                <dd className="tabular-nums">{formatMoney(order.subtotalMinor)}</dd>
              </div>
              {order.discountMinor ? (
                <div className="flex justify-between">
                  <dt className="text-muted">Discount {order.couponCode ? `(${order.couponCode})` : ""}</dt>
                  <dd className="tabular-nums">−{formatMoney(order.discountMinor)}</dd>
                </div>
              ) : null}
              <div className="flex justify-between">
                <dt className="text-muted">{order.shippingMethodName}</dt>
                <dd className="tabular-nums">{order.shippingMinor ? formatMoney(order.shippingMinor) : "Free"}</dd>
              </div>
              <div className="flex justify-between border-t border-line pt-2 font-medium">
                <dt>Total</dt>
                <dd className="tabular-nums">{formatMoney(order.totalMinor)}</dd>
              </div>
              <div className="flex justify-between text-xs text-muted">
                <dt>Includes GST</dt>
                <dd className="tabular-nums">{formatMoney(order.taxMinor)}</dd>
              </div>
            </dl>
          </Panel>

          <Panel title="Timeline">
            <OrderTimeline status={order.status} timeline={order.timeline} />
          </Panel>

          <Panel title="Payments" description="Every attempt and the gateway events that moved it" bodyClassName="p-0">
            {result.payments.length === 0 ? (
              <p className="px-5 py-8 text-sm text-muted">No payment attempt yet.</p>
            ) : (
              <ul>
                {result.payments.map((payment) => (
                  <li key={payment.id} className="border-t border-line px-5 py-4 first:border-t-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm">
                        <span className="font-medium">{payment.status.toLowerCase().replaceAll("_", " ")}</span>
                        <span className="text-muted">
                          {" "}
                          · {payment.provider === "MOCK" ? "Mock gateway" : "Razorpay"}
                          {payment.instrumentLabel ? ` · ${payment.instrumentLabel}` : payment.method ? ` · ${payment.method}` : ""}
                        </span>
                      </p>
                      <p className="text-sm tabular-nums">
                        {formatMoney(payment.amountMinor)}
                        {payment.refundedMinor ? <span className="text-muted"> · {formatMoney(payment.refundedMinor)} refunded</span> : null}
                      </p>
                    </div>
                    <p className="mt-1 font-mono text-[0.6875rem] text-muted">
                      {payment.providerOrderId}
                      {payment.providerPaymentId ? ` / ${payment.providerPaymentId}` : ""}
                    </p>
                    {payment.events.length ? (
                      <ol className="mt-3 space-y-1 border-l border-line pl-3 text-xs">
                        {payment.events.map((event) => (
                          <li key={event.id} className="flex flex-wrap gap-x-2">
                            <span className="font-mono">{event.type}</span>
                            <span className="text-muted">via {event.source.toLowerCase().replaceAll("_", " ")}</span>
                            <span className="text-faint">{formatDateTime(event.createdAt)}</span>
                          </li>
                        ))}
                      </ol>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            {order.refunds.length ? (
              <div className="border-t border-line px-5 py-4">
                <p className="mb-2 text-xs font-medium">Refunds</p>
                <ul className="space-y-1 text-sm">
                  {order.refunds.map((refund) => (
                    <li key={refund.createdAt} className="flex flex-wrap justify-between gap-2">
                      <span>
                        {formatMoney(refund.amountMinor)} <span className="text-muted">· {refund.status.toLowerCase()} · {refund.reason}</span>
                      </span>
                      <span className="text-xs text-muted">{formatDateTime(refund.createdAt)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </Panel>
        </div>

        <div className="min-w-0 space-y-4">
          <Panel title="Fulfilment">
            <FulfilmentForm orderId={order.id} nextStatuses={result.nextStatuses} />
            {order.tracking ? (
              <p className="mt-4 border-t border-line pt-4 text-sm">
                <span className="text-muted">Tracking:</span> {order.tracking.carrier} · <span className="font-mono">{order.tracking.number}</span>
              </p>
            ) : null}
            {result.refundableMinor > 0 ? (
              <div className="mt-4 border-t border-line pt-4">
                <RefundDialog orderId={order.id} refundableMinor={result.refundableMinor} shipped={shipped} />
              </div>
            ) : null}
          </Panel>
          <Panel title="Ship to">
            <address className="text-sm leading-relaxed not-italic">
              {address.fullName}
              <br />
              {address.line1}
              {address.line2 ? (
                <>
                  <br />
                  {address.line2}
                </>
              ) : null}
              {address.landmark ? (
                <>
                  <br />
                  {address.landmark}
                </>
              ) : null}
              <br />
              {address.city}, {address.state} {address.postalCode}
              <br />
              <span className="text-muted">+91 {address.phone}</span>
            </address>
          </Panel>
        </div>
      </div>
    </>
  );
}
