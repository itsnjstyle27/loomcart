import type { Metadata } from "next";
import { WishlistView } from "@/components/wishlist/wishlist-view";

export const metadata: Metadata = { title: "Wishlist", robots: { index: false } };

export default function WishlistPage() {
  return (
    <div className="container-page pt-10 lg:pt-14">
      <p className="eyebrow">Saved for later</p>
      <h1 className="display mt-3 text-5xl lg:text-6xl">Wishlist</h1>
      <WishlistView />
    </div>
  );
}
