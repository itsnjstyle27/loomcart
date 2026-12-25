"use client";

import type { Route } from "next";

import Link from "next/link";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Lock, MapPin, Plus, Truck } from "lucide-react";
import { toast } from "sonner";
import { apiFetch, ApiError } from "@/lib/api-client";
import { openRazorpayCheckout } from "@/lib/razorpay-checkout";
import { AddressForm } from "@/components/checkout/address-form";
import { MockPaymentSheet, type MockOutcome } from "@/components/checkout/mock-payment-sheet";
import { Button } from "@/components/ui/button";
import { FormAlert, Input } from "@/components/ui/field";
import { SmartImage } from "@/components/ui/smart-image";
import { applyCoupon, removeCoupon, setCart } from "@/components/shop/shop-store";
import { formatMoney } from "@/shared/money";
import type { AddressDTO, CartDTO, ShippingMethodDTO } from "@/shared/types/commerce";
import { cn } from "@/lib/utils";

type Totals = { subtotalMinor: number; discountMinor: number; shippingMinor: number; taxMinor: number; totalMinor: number; coupon: { code: string; applied: boolean } | null };
type Session = { orderId: string; orderNumber: string; provider: "razorpay" | "mock"; keyId: string; providerOrderId: string; amountMinor: number; currency: string; customer: { name: string; email: string }; expiresAt: string | null };

/**
 * Checkout: address → delivery → review & pay. Every number shown comes from the server
 * (preview endpoint); the "Pay" step creates the order, opens the payment sheet, and hands
 * the gateway's signed response to /api/payments/verify. A failed or dismissed payment keeps
 * the order and its reserved stock until the window closes, so retrying never double-charges
 * or double-reserves.
 */
export function CheckoutFlow({ initialAddresses, shippingMethods, initialCart, initialTotals }: { initialAddresses: AddressDTO[]; shippingMethods: ShippingMethodDTO[]; initialCart: CartDTO; initialTotals: Totals }) {
  const router = useRouter();
  const [addresses, setAddresses] = useState(initialAddresses);
  const [addressId, setAddressId] = useState(initialAddresses.find((address) => address.isDefault)?.id ?? initialAddresses[0]?.id ?? null);
  const [adding, setAdding] = useState(initialAddresses.length === 0);
  const [shipping, setShipping] = useState(shippingMethods[0]?.code ?? "STANDARD");
  const [cart, setLocalCart] = useState(initialCart);
  const [totals, setTotals] = useState(initialTotals);
  const [loadingTotals, setLoadingTotals] = useState(false);
  const [couponCode, setCouponCode] = useState("");
  const [couponError, setCouponError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [placing, setPlacing] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [mockOpen, setMockOpen] = useState(false);
  const attempt = useRef({ contents: "", key: "" });
  const latestPreview = useRef(0);

  /** The same order keeps its idempotency key across retries; a changed address, delivery method, code or bag is a new order. */
  const checkoutKey = () => {
    const contents = JSON.stringify([addressId, shipping, cart.coupon?.code, cart.lines.map((line) => [line.variantId, line.quantity, line.unitPriceMinor])]);
    if (attempt.current.contents !== contents) attempt.current = { contents, key: crypto.randomUUID().replaceAll("-", "") };
    return attempt.current.key;
  };

  const refreshTotals = async (method = shipping) => {
    const request = ++latestPreview.current;
    const isLatest = () => request === latestPreview.current;
    setLoadingTotals(true);
    try {
      const preview = await apiFetch<{ cart: CartDTO; totals: Totals | null }>(`/api/checkout/preview?shipping=${encodeURIComponent(method)}`);
      if (!isLatest()) return;
      setLocalCart(preview.cart);
      setCart(preview.cart);
      if (preview.totals) setTotals(preview.totals);
      if (preview.cart.lines.length === 0) router.replace("/cart");
    } catch (caught) {
      if (isLatest()) setError(caught instanceof ApiError ? caught.message : "We could not refresh your total. Please try again.");
    } finally {
      if (isLatest()) setLoadingTotals(false);
    }
  };

  const chooseShipping = (code: string) => {
    setShipping(code);
    void refreshTotals(code);
  };

  const finish = async (payload: { orderId: string; providerOrderId: string; providerPaymentId: string; signature: string }, orderNumber: string) => {
    await apiFetch("/api/payments/verify", { method: "POST", body: payload });
    router.push(`/checkout/confirmation/${orderNumber}` as Route);
  };

  const pay = async () => {
    if (!addressId) {
      setError("Choose a delivery address.");
      return;
    }
    setError(null);
    setPlacing(true);
    try {
      const order = await apiFetch<{ orderId: string; orderNumber: string }>("/api/checkout", {
        method: "POST",
        body: { addressId, shippingMethod: shipping },
        headers: { "idempotency-key": checkoutKey() },
      });
      const created = await apiFetch<Session>("/api/payments/create-order", { method: "POST", body: { orderId: order.orderId } });
      setSession(created);
      if (created.provider === "mock") {
        setMockOpen(true);
        return;
      }
      const result = await openRazorpayCheckout(created);
      if (result.status === "success") {
        await finish(
          { orderId: created.orderId, providerOrderId: result.response.razorpay_order_id, providerPaymentId: result.response.razorpay_payment_id, signature: result.response.razorpay_signature },
          created.orderNumber,
        );
      } else if (result.status === "failed") {
        setError(`Payment declined: ${result.message} Your items are held; you can try again.`);
      } else {
        toast("Payment window closed. Your items are held for a few minutes.");
      }
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 409) {
        // An earlier attempt was charged after all: show that order instead of starting another.
        if (typeof caught.details.paidOrderNumber === "string") {
          router.push(`/checkout/confirmation/${caught.details.paidOrderNumber}` as Route);
          return;
        }
        attempt.current = { contents: "", key: "" };
        setError(caught.message);
        void refreshTotals();
      } else setError(caught instanceof ApiError ? caught.message : "Something went wrong. Please try again.");
    } finally {
      setPlacing(false);
    }
  };

  const submitMock = async ({ method, outcome }: MockOutcome) => {
    if (!session) return;
    try {
      const response = await apiFetch<{ providerPaymentId: string; signature: string | null; error: { description: string | null } | null }>("/api/payments/mock/authorize", {
        method: "POST",
        body: { providerOrderId: session.providerOrderId, method, outcome },
      });
      if (!response.signature) {
        setMockOpen(false);
        setError(`Payment declined: ${response.error?.description ?? "Please try another method."} Your items are held; you can try again.`);
        return;
      }
      await finish({ orderId: session.orderId, providerOrderId: session.providerOrderId, providerPaymentId: response.providerPaymentId, signature: response.signature }, session.orderNumber);
    } catch (caught) {
      setMockOpen(false);
      setError(caught instanceof ApiError ? caught.message : "Payment could not be verified.");
    }
  };

  const submitCoupon = async () => {
    if (!couponCode.trim()) return;
    const message = await applyCoupon(couponCode);
    setCouponError(message);
    if (!message) {
      setCouponCode("");
      await refreshTotals();
    }
  };

  const selectedMethod = shippingMethods.find((method) => method.code === shipping);

  return (
    <div className="grid gap-12 lg:grid-cols-12 lg:gap-16">
      <div className="space-y-12 lg:col-span-7">
        {/* Step 1: address */}
        <section aria-labelledby="step-address">
          <h2 id="step-address" className="flex items-center gap-3 text-xs font-medium tracking-[0.14em] uppercase">
            <span className="flex size-6 items-center justify-center rounded-full bg-ink text-[0.6875rem] text-paper">1</span> Delivery address
          </h2>
          <div className="mt-6 grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Saved addresses">
            {addresses.map((address) => (
              <button
                key={address.id}
                type="button"
                role="radio"
                aria-checked={addressId === address.id}
                onClick={() => setAddressId(address.id)}
                className={cn("relative border p-5 text-left text-sm transition-colors", addressId === address.id ? "border-ink bg-canvas" : "border-line-strong hover:border-ink")}
                data-testid="address-option"
              >
                {addressId === address.id ? <Check className="absolute top-4 right-4 size-4" strokeWidth={2} /> : null}
                <p className="flex items-center gap-2 font-medium">
                  <MapPin className="size-3.5" strokeWidth={1.5} /> {address.label ?? "Address"} {address.isDefault ? <span className="text-xs font-normal text-muted">· Default</span> : null}
                </p>
                <p className="mt-2 leading-relaxed text-ink-soft">
                  {address.fullName}
                  <br />
                  {address.line1}
                  {address.line2 ? `, ${address.line2}` : ""}
                  <br />
                  {address.city}, {address.state} {address.postalCode}
                </p>
                <p className="mt-1 text-xs text-muted">+91 {address.phone}</p>
              </button>
            ))}
            {!adding ? (
              <button type="button" onClick={() => setAdding(true)} className="flex min-h-36 items-center justify-center gap-2 border border-dashed border-line-strong text-sm transition-colors hover:border-ink">
                <Plus className="size-4" strokeWidth={1.5} /> Add a new address
              </button>
            ) : null}
          </div>
          {adding ? (
            <div className="mt-6 border border-line bg-canvas p-6">
              <p className="mb-5 text-sm font-medium">New address</p>
              <AddressForm
                submitLabel="Use this address"
                onSaved={(saved) => {
                  setAddresses((current) => [saved, ...current.filter((item) => item.id !== saved.id)]);
                  setAddressId(saved.id);
                  setAdding(false);
                }}
                onCancel={addresses.length ? () => setAdding(false) : undefined}
              />
            </div>
          ) : null}
        </section>

        {/* Step 2: delivery */}
        <section aria-labelledby="step-delivery">
          <h2 id="step-delivery" className="flex items-center gap-3 text-xs font-medium tracking-[0.14em] uppercase">
            <span className="flex size-6 items-center justify-center rounded-full bg-ink text-[0.6875rem] text-paper">2</span> Delivery method
          </h2>
          <div className="mt-6 space-y-3" role="radiogroup" aria-label="Delivery method">
            {shippingMethods.map((method) => {
              const free = method.freeOverMinor !== null && totals.subtotalMinor - totals.discountMinor >= method.freeOverMinor;
              return (
                <button
                  key={method.code}
                  type="button"
                  role="radio"
                  aria-checked={shipping === method.code}
                  onClick={() => chooseShipping(method.code)}
                  className={cn("flex w-full items-center gap-4 border p-5 text-left transition-colors", shipping === method.code ? "border-ink bg-canvas" : "border-line-strong hover:border-ink")}
                >
                  <span className={cn("size-4 shrink-0 rounded-full border", shipping === method.code ? "border-[5px] border-ink" : "border-line-strong")} />
                  <Truck className="size-4 shrink-0" strokeWidth={1.5} />
                  <span className="flex-1">
                    <span className="block text-sm font-medium">{method.name}</span>
                    <span className="block text-xs text-muted">{method.description}</span>
                  </span>
                  <span className="text-sm tabular-nums">{free ? "Free" : formatMoney(method.priceMinor)}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Step 3: review */}
        <section aria-labelledby="step-review">
          <h2 id="step-review" className="flex items-center gap-3 text-xs font-medium tracking-[0.14em] uppercase">
            <span className="flex size-6 items-center justify-center rounded-full bg-ink text-[0.6875rem] text-paper">3</span> Review items
          </h2>
          <ul className="mt-6 divide-y divide-line border-y border-line">
            {cart.lines.map((line) => (
              <li key={line.id} className="flex gap-4 py-4">
                <div className="relative h-24 w-19 shrink-0 overflow-hidden bg-sand">{line.imageUrl ? <SmartImage src={line.imageUrl} alt={line.name} fill sizes="80px" className="object-cover" /> : null}</div>
                <div className="flex flex-1 justify-between gap-3 text-sm">
                  <div>
                    <p>{line.name}</p>
                    <p className="mt-1 text-xs text-muted">
                      {line.colorName} · {line.size} · Qty {line.quantity}
                    </p>
                    {line.issue ? <p className="mt-1 text-xs text-danger">Needs attention in your bag</p> : null}
                  </div>
                  <p className="tabular-nums">{formatMoney(line.lineTotalMinor)}</p>
                </div>
              </li>
            ))}
          </ul>
          <Link href="/cart" className="mt-3 inline-block text-xs underline underline-offset-4">
            Edit bag
          </Link>
        </section>
      </div>

      {/* Summary */}
      <aside className="lg:col-span-5" aria-label="Order summary">
        <div className="bg-canvas p-6 sm:p-8 lg:sticky lg:top-28">
          <h2 className="display text-3xl">Summary</h2>
          <div className="mt-6">
            {cart.coupon ? (
              <div className="flex items-center justify-between bg-sand px-4 py-3 text-sm">
                <span>
                  Code <strong className="font-medium">{cart.coupon.code}</strong> {cart.coupon.applied ? "applied" : <span className="text-warning">· {cart.coupon.message}</span>}
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    await removeCoupon();
                    await refreshTotals();
                  }}
                  className="text-xs underline"
                >
                  Remove
                </button>
              </div>
            ) : (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void submitCoupon();
                }}
                className="flex gap-2"
              >
                <Input value={couponCode} onChange={(event) => setCouponCode(event.target.value.toUpperCase())} placeholder="Promo code" aria-label="Promo code" maxLength={40} className="h-10 uppercase" />
                <Button type="submit" variant="outline" size="sm" className="h-10">
                  Apply
                </Button>
              </form>
            )}
            {couponError ? <p className="mt-2 text-xs text-danger">{couponError}</p> : null}
          </div>
          <dl className={cn("mt-6 space-y-2.5 text-sm transition-opacity", loadingTotals && "opacity-50")} data-testid="checkout-totals">
            <div className="flex justify-between">
              <dt className="text-muted">Subtotal</dt>
              <dd className="tabular-nums">{formatMoney(totals.subtotalMinor)}</dd>
            </div>
            {totals.discountMinor > 0 ? (
              <div className="flex justify-between text-accent">
                <dt>Discount</dt>
                <dd className="tabular-nums">−{formatMoney(totals.discountMinor)}</dd>
              </div>
            ) : null}
            <div className="flex justify-between">
              <dt className="text-muted">{selectedMethod?.name ?? "Delivery"}</dt>
              <dd className="tabular-nums">{totals.shippingMinor === 0 ? "Free" : formatMoney(totals.shippingMinor)}</dd>
            </div>
            <div className="flex justify-between border-t border-line pt-4 text-lg">
              <dt>Total</dt>
              <dd className="tabular-nums" data-testid="checkout-total">
                {formatMoney(totals.totalMinor)}
              </dd>
            </div>
            <p className="text-right text-xs text-muted">Includes GST of {formatMoney(totals.taxMinor)}</p>
          </dl>
          {error ? (
            <div className="mt-5">
              <FormAlert>{error}</FormAlert>
            </div>
          ) : null}
          <Button size="lg" className="mt-6 w-full" onClick={pay} loading={placing} disabled={!addressId || cart.hasIssues || loadingTotals} data-testid="place-order">
            <Lock className="size-4" /> Pay {formatMoney(totals.totalMinor)}
          </Button>
          <p className="mt-4 text-center text-xs leading-relaxed text-muted">Cards, UPI and netbanking via Razorpay. Your items are held for 15 minutes while you pay.</p>
        </div>
      </aside>

      {session ? <MockPaymentSheet open={mockOpen} amountMinor={session.amountMinor} onClose={() => setMockOpen(false)} onSubmit={submitMock} /> : null}
    </div>
  );
}
