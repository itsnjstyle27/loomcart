import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { requireUserPage } from "@/server/auth/session";
import { listAddresses } from "@/server/addresses/address.service";
import { listShippingMethods } from "@/server/pricing/coupon.service";
import { previewCheckout } from "@/server/checkout/checkout.service";
import { prisma } from "@/server/db/client";
import { CheckoutFlow } from "@/components/checkout/checkout-flow";

export const metadata: Metadata = { title: "Checkout", robots: { index: false } };

async function CheckoutContent() {
  const user = await requireUserPage("/checkout");
  const [addresses, shippingMethods, preview] = await Promise.all([listAddresses(user.id), listShippingMethods(prisma), previewCheckout(user.id)]);
  if (!preview.priced || preview.cart.lines.length === 0) redirect("/cart");
  const { priced } = preview;
  return (
    <CheckoutFlow
      initialAddresses={addresses}
      shippingMethods={shippingMethods}
      initialCart={preview.cart}
      initialTotals={{
        subtotalMinor: priced.subtotalMinor,
        discountMinor: priced.discountMinor,
        shippingMinor: priced.shippingMinor,
        taxMinor: priced.taxMinor,
        totalMinor: priced.totalMinor,
        coupon: priced.coupon,
      }}
    />
  );
}

export default function CheckoutPage() {
  return (
    <div className="container-page pt-10 lg:pt-14">
      <p className="eyebrow">Secure checkout</p>
      <h1 className="display mt-3 text-5xl lg:text-6xl">Checkout</h1>
      <div className="mt-12">
        <Suspense
          fallback={
            <div className="grid gap-12 lg:grid-cols-12" aria-busy="true">
              <div className="space-y-4 lg:col-span-7">
                <div className="skeleton h-40" />
                <div className="skeleton h-32" />
              </div>
              <div className="skeleton h-96 lg:col-span-5" />
            </div>
          }
        >
          <CheckoutContent />
        </Suspense>
      </div>
    </div>
  );
}
