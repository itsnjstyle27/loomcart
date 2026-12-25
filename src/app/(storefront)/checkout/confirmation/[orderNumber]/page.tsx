import type { Route } from "next";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CheckCircle2, CircleX, Clock } from "lucide-react";
import { requireUserPage } from "@/server/auth/session";
import { getOrderForUser } from "@/server/orders/order.service";
import { NotFoundError } from "@/server/errors";
import { Button } from "@/components/ui/button";
import { SmartImage } from "@/components/ui/smart-image";
import { AwaitPayment } from "@/components/checkout/await-payment";
import { formatMoney } from "@/shared/money";

export const metadata: Metadata = { title: "Your order", robots: { index: false } };

async function Confirmation({ orderNumber }: { orderNumber: string }) {
  const user = await requireUserPage(`/checkout/confirmation/${orderNumber}`);
  const order = await getOrderForUser(user.id, orderNumber).catch((error: unknown) => {
    if (error instanceof NotFoundError) notFound();
    throw error;
  });
  const closed = order.status === "EXPIRED" || order.status === "CANCELLED";
  const paid = !closed && order.status !== "PENDING_PAYMENT";

  return (
    <div className="mx-auto max-w-3xl">
      {paid ? (
        <div className="text-center" data-testid="order-confirmed">
          <CheckCircle2 className="mx-auto size-10 text-success" strokeWidth={1.25} />
          <p className="eyebrow mt-6">Order {order.orderNumber}</p>
          <h1 className="display mt-3 text-5xl sm:text-6xl">Thank you, {order.customerName.split(" ")[0]}.</h1>
          <p className="mt-4 text-sm text-ink-soft">Your payment was received and your order is confirmed. A confirmation is on its way to {order.customerEmail}.</p>
        </div>
      ) : closed ? (
        <div className="text-center">
          <CircleX className="mx-auto size-10 text-warning" strokeWidth={1.25} />
          <p className="eyebrow mt-6">Order {order.orderNumber}</p>
          <h1 className="display mt-3 text-5xl">This order was not placed</h1>
          <p className="mt-4 text-sm text-ink-soft">
            {order.status === "EXPIRED" ? "The payment window closed before we received your payment." : "It was cancelled before payment."} You can check out again from your bag. If you were charged, the money is returned automatically.
          </p>
        </div>
      ) : (
        <div className="text-center">
          <Clock className="mx-auto size-10 text-warning" strokeWidth={1.25} />
          <h1 className="display mt-6 text-5xl">Confirming your payment…</h1>
          <p className="mt-4 text-sm text-ink-soft">This usually takes a few seconds. You can safely leave this page; we will email you as soon as it is confirmed.</p>
          <AwaitPayment orderNumber={order.orderNumber} />
        </div>
      )}

      <div className="mt-14 bg-canvas p-6 sm:p-10">
        <ul className="divide-y divide-line">
          {order.items.map((item) => (
            <li key={item.id} className="flex gap-4 py-4 first:pt-0">
              <div className="relative h-24 w-19 shrink-0 overflow-hidden bg-sand">{item.imageUrl ? <SmartImage src={item.imageUrl} alt={item.productName} fill sizes="80px" className="object-cover" /> : null}</div>
              <div className="flex flex-1 justify-between gap-4 text-sm">
                <div>
                  <p>{item.productName}</p>
                  <p className="mt-1 text-xs text-muted">
                    {item.colorName} · {item.size} · Qty {item.quantity}
                  </p>
                </div>
                <p className="tabular-nums">{formatMoney(item.lineTotalMinor)}</p>
              </div>
            </li>
          ))}
        </ul>
        <dl className="mt-6 space-y-2 border-t border-line pt-6 text-sm">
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
          <div className="flex justify-between text-base font-medium">
            <dt>{paid ? "Total paid" : "Total"}</dt>
            <dd className="tabular-nums">{formatMoney(order.totalMinor)}</dd>
          </div>
        </dl>
        <div className="mt-8 grid gap-6 border-t border-line pt-6 text-sm sm:grid-cols-2">
          <div>
            <p className="eyebrow mb-2">Delivering to</p>
            <p className="leading-relaxed text-ink-soft">
              {order.shippingAddress.fullName}
              <br />
              {order.shippingAddress.line1}
              {order.shippingAddress.line2 ? `, ${order.shippingAddress.line2}` : ""}
              <br />
              {order.shippingAddress.city}, {order.shippingAddress.state} {order.shippingAddress.postalCode}
            </p>
          </div>
          <div>
            <p className="eyebrow mb-2">Payment</p>
            <p className="text-ink-soft">{order.payment?.instrumentLabel ?? order.payment?.method ?? "Pending"}</p>
          </div>
        </div>
      </div>
      <div className="mt-10 flex flex-wrap justify-center gap-3">
        <Button asChild>
          <Link href={`/account/orders/${order.orderNumber}` as Route}>Track your order</Link>
        </Button>
        <Button asChild variant="secondary">
          <Link href="/">Continue shopping</Link>
        </Button>
      </div>
    </div>
  );
}

export default function ConfirmationPage({ params }: PageProps<"/checkout/confirmation/[orderNumber]">) {
  return (
    <div className="container-page pt-14 lg:pt-20">
      <Suspense fallback={<div className="skeleton mx-auto h-96 max-w-3xl" />}>
        {params.then(({ orderNumber }) => (
          <Confirmation orderNumber={orderNumber} />
        ))}
      </Suspense>
    </div>
  );
}
