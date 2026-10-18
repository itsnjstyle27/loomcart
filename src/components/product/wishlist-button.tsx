"use client";

import { Heart } from "lucide-react";
import { toggleWishlist, useShop } from "@/components/shop/shop-store";
import { cn } from "@/lib/utils";

export function WishlistButton({ productId, productName, className, variant = "icon" }: { productId: string; productName: string; className?: string; variant?: "icon" | "full" }) {
  const saved = useShop((state) => state.wishlistIds.includes(productId));
  const ready = useShop((state) => state.ready);

  if (variant === "full") {
    return (
      <button
        type="button"
        onClick={() => toggleWishlist(productId, productName)}
        aria-pressed={saved}
        disabled={!ready}
        data-testid="wishlist-save"
        className={cn("inline-flex h-13 items-center justify-center gap-2 border border-ink px-5 text-[0.8125rem] tracking-[0.14em] uppercase transition-colors hover:bg-ink hover:text-paper", className)}
      >
        <Heart className={cn("size-4 transition-transform", saved && "scale-110 fill-current")} strokeWidth={1.5} />
        {saved ? "Saved" : "Save"}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => toggleWishlist(productId, productName)}
      aria-pressed={saved}
      aria-label={saved ? `Remove ${productName} from wishlist` : `Save ${productName} to wishlist`}
      className={cn("flex size-9 items-center justify-center rounded-full bg-canvas/0 transition-colors hover:bg-canvas/80", className)}
      data-testid="wishlist-toggle"
    >
      <Heart className={cn("size-[1.1rem] transition-all duration-300", saved ? "scale-110 fill-ink text-ink" : "text-ink")} strokeWidth={1.4} />
    </button>
  );
}
