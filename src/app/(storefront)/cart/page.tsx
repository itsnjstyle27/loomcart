import type { Metadata } from "next";
import { Suspense } from "react";
import { CartView } from "@/components/cart/cart-view";
import { RecommendationSection, RailSkeleton } from "@/components/recommendations/recommendation-section";
import { getCartOwner } from "@/server/http/identity";
import { cartProductIds } from "@/server/cart/cart.service";
import { connection } from "next/server";

export const metadata: Metadata = { title: "Your bag", robots: { index: false } };

/** "Complete the look": recommendations anchored on what is already in the bag. */
async function CompleteTheLook() {
  await connection();
  const ids = await cartProductIds(await getCartOwner());
  if (ids.length === 0) return null;
  return <RecommendationSection surface="CART" anchorProductIds={ids} title="Complete the look" eyebrow="Goes well with your bag" limit={8} />;
}

export default function CartPage() {
  return (
    <>
      <div className="container-page pt-10 lg:pt-14">
        <h1 className="display text-5xl lg:text-6xl">Your bag</h1>
        <CartView />
      </div>
      <Suspense fallback={<RailSkeleton title="Complete the look" />}>
        <CompleteTheLook />
      </Suspense>
    </>
  );
}
