"use client";

import type { Route } from "next";

import Link from "next/link";
import { useState } from "react";
import { ShoppingBag } from "lucide-react";
import { applyCoupon, removeCoupon, useShop } from "@/components/shop/shop-store";
import { CartLine } from "@/components/cart/cart-line";
import { FreeShippingMeter } from "@/components/cart/free-shipping-meter";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/misc";
import { Input } from "@/components/ui/field";
import { formatMoney } from "@/shared/money";

/** Full bag page. Reads the same store as the drawer; every total is the server's. */
export function CartView() {
  const ready = useShop((state) => state.ready);
  const cart = useShop((state) => state.cart);
  const [code, setCode] = useState("");
  const [couponError, setCouponError] = useState<string | null>(null);

  if (!ready) {
    return (
      <div className="mt-10 grid gap-12 lg:grid-cols-12" aria-busy="true">
        <div className="space-y-4 lg:col-span-8">
          <div className="skeleton h-36" />
          <div className="skeleton h-36" />
        </div>
        <div className="skeleton h-72 lg:col-span-4" />
      </div>
    );
  }
  if (cart.lines.length === 0) {
    return (
      <EmptyState
        icon={<ShoppingBag />}
        title="Your bag is empty"
        description="Have a look around: new arrivals land every week."
        action={
          <Button asChild>
            <Link href={"/products?sort=newest" as Route}>Shop new arrivals</Link>
          </Button>
        }
      />
    );
  }
  return (
    <div className="mt-10 grid gap-12 lg:grid-cols-12">
      <div className="lg:col-span-8">
        <FreeShippingMeter remainingMinor={cart.totals.freeShippingRemainingMinor} thresholdMinor={cart.totals.freeShippingThresholdMinor} />
        <ul className="mt-6 divide-y divide-line border-y border-line">
          {cart.lines.map((line) => (
            <li key={line.id} className="py-6">
              <CartLine line={line} />
            </li>
          ))}
        </ul>
      </div>
      <aside className="lg:col-span-4" aria-label="Order summary">
        <div className="bg-canvas p-6 sm:p-8 lg:sticky lg:top-28">
          <h2 className="display text-3xl">Summary</h2>
          <div className="mt-6">
            {cart.coupon ? (
              <div className="flex items-center justify-between bg-sand px-4 py-3 text-sm">
                <span>
                  <strong className="font-medium">{cart.coupon.code}</strong> {cart.coupon.applied ? "applied" : <span className="text-warning">· {cart.coupon.message}</span>}
                </span>
                <button type="button" onClick={() => removeCoupon()} className="text-xs underline">
                  Remove
                </button>
              </div>
            ) : (
              <form
                className="flex gap-2"
                onSubmit={async (event) => {
                  event.preventDefault();
                  const message = await applyCoupon(code);
                  setCouponError(message);
                  if (!message) setCode("");
                }}
              >
                <Input value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} placeholder="Promo code" aria-label="Promo code" className="h-10 uppercase" maxLength={40} />
                <Button type="submit" variant="outline" size="sm" className="h-10">
                  Apply
                </Button>
              </form>
            )}
            {couponError ? <p className="mt-2 text-xs text-danger">{couponError}</p> : <p className="mt-2 text-xs text-muted">Try WELCOME10 on your first order.</p>}
          </div>
          <dl className="mt-6 space-y-2.5 text-sm">
            <div className="flex justify-between">
              <dt className="text-muted">Subtotal</dt>
              <dd className="tabular-nums">{formatMoney(cart.totals.subtotalMinor)}</dd>
            </div>
            {cart.totals.discountMinor > 0 ? (
              <div className="flex justify-between text-accent">
                <dt>Discount</dt>
                <dd className="tabular-nums">−{formatMoney(cart.totals.discountMinor)}</dd>
              </div>
            ) : null}
            <div className="flex justify-between">
              <dt className="text-muted">Estimated delivery</dt>
              <dd className="tabular-nums">{cart.totals.shippingMinor === 0 ? "Free" : formatMoney(cart.totals.shippingMinor)}</dd>
            </div>
            <div className="flex justify-between border-t border-line pt-4 text-lg">
              <dt>Total</dt>
              <dd className="tabular-nums">{formatMoney(cart.totals.totalMinor)}</dd>
            </div>
            <p className="text-right text-xs text-muted">Includes GST of {formatMoney(cart.totals.taxMinor)}</p>
          </dl>
          {cart.hasIssues ? <p className="mt-4 text-xs text-danger">Resolve the highlighted items to continue.</p> : null}
          <Button asChild size="lg" className="mt-6 w-full" aria-disabled={cart.hasIssues}>
            <Link href={cart.hasIssues ? "/cart" : "/checkout"} data-testid="go-to-checkout">
              Checkout
            </Link>
          </Button>
        </div>
      </aside>
    </div>
  );
}
