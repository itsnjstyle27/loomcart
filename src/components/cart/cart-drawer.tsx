"use client";

import type { Route } from "next";

import Link from "next/link";
import { ShoppingBag, X } from "lucide-react";
import { Dialog, DialogClose, DialogTitle, SheetContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { setDrawerOpen, useShop } from "@/components/shop/shop-store";
import { CartLine } from "@/components/cart/cart-line";
import { FreeShippingMeter } from "@/components/cart/free-shipping-meter";
import { formatMoney } from "@/shared/money";

/** Slide-over bag. Opens after add-to-cart and from the header; all numbers come from the server DTO. */
export function CartDrawer() {
  const open = useShop((state) => state.drawerOpen);
  const cart = useShop((state) => state.cart);

  return (
    <Dialog open={open} onOpenChange={setDrawerOpen}>
      <SheetContent side="right" aria-describedby={undefined} data-testid="cart-drawer">
        <div className="flex h-16 shrink-0 items-center justify-between border-b border-line px-6">
          <DialogTitle className="text-2xl">
            Your bag {cart.itemCount > 0 ? <span className="font-sans text-sm text-muted">({cart.itemCount})</span> : null}
          </DialogTitle>
          <DialogClose className="p-2" aria-label="Close bag">
            <X className="size-5" strokeWidth={1.5} />
          </DialogClose>
        </div>

        {cart.lines.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center px-8 text-center">
            <ShoppingBag className="size-10 text-faint" strokeWidth={1} />
            <p className="display mt-6 text-3xl">Your bag is empty</p>
            <p className="mt-2 text-sm text-muted">Pieces you add will appear here.</p>
            <Button asChild className="mt-8" onClick={() => setDrawerOpen(false)}>
              <Link href={"/products?sort=newest" as Route}>Shop new arrivals</Link>
            </Button>
          </div>
        ) : (
          <>
            <div className="border-b border-line px-6 py-4">
              <FreeShippingMeter remainingMinor={cart.totals.freeShippingRemainingMinor} thresholdMinor={cart.totals.freeShippingThresholdMinor} />
            </div>
            <ul className="flex-1 divide-y divide-line overflow-y-auto px-6">
              {cart.lines.map((line) => (
                <li key={line.id} className="py-5">
                  <CartLine line={line} compact onNavigate={() => setDrawerOpen(false)} />
                </li>
              ))}
            </ul>
            <div className="shrink-0 border-t border-line px-6 py-5">
              <dl className="space-y-1.5 text-sm">
                <div className="flex justify-between">
                  <dt className="text-muted">Subtotal</dt>
                  <dd className="tabular-nums">{formatMoney(cart.totals.subtotalMinor)}</dd>
                </div>
                {cart.totals.discountMinor > 0 ? (
                  <div className="flex justify-between text-accent">
                    <dt>Discount {cart.coupon?.code ? `(${cart.coupon.code})` : ""}</dt>
                    <dd className="tabular-nums">−{formatMoney(cart.totals.discountMinor)}</dd>
                  </div>
                ) : null}
                <div className="flex justify-between">
                  <dt className="text-muted">Delivery</dt>
                  <dd className="tabular-nums">{cart.totals.shippingMinor === 0 ? "Free" : formatMoney(cart.totals.shippingMinor)}</dd>
                </div>
                <div className="flex justify-between border-t border-line pt-3 text-base font-medium">
                  <dt>Total</dt>
                  <dd className="tabular-nums">{formatMoney(cart.totals.totalMinor)}</dd>
                </div>
                <p className="text-right text-xs text-muted">Includes GST of {formatMoney(cart.totals.taxMinor)}</p>
              </dl>
              {cart.hasIssues ? <p className="mt-3 text-xs text-danger">Some items need your attention before checkout.</p> : null}
              <div className="mt-5 grid gap-2">
                <Button asChild size="lg" onClick={() => setDrawerOpen(false)}>
                  <Link href="/checkout" aria-disabled={cart.hasIssues}>
                    Checkout
                  </Link>
                </Button>
                <Button asChild variant="outline" onClick={() => setDrawerOpen(false)}>
                  <Link href="/cart">View bag</Link>
                </Button>
              </div>
            </div>
          </>
        )}
      </SheetContent>
    </Dialog>
  );
}
