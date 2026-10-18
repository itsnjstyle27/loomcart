"use client";

import Link from "next/link";
import { Heart, ShoppingBag, User } from "lucide-react";
import { setDrawerOpen, useShop } from "@/components/shop/shop-store";
import { cn } from "@/lib/utils";

function Count({ value }: { value: number }) {
  if (value <= 0) return null;
  return (
    <span className="absolute -top-0.5 -right-0.5 flex min-w-[1.05rem] items-center justify-center rounded-full bg-ink px-1 text-[0.625rem] leading-[1.05rem] font-medium text-paper tabular-nums animate-in zoom-in-50">
      {value > 99 ? "99+" : value}
    </span>
  );
}

export function HeaderActions() {
  const ready = useShop((state) => state.ready);
  const user = useShop((state) => state.user);
  const cartCount = useShop((state) => state.cart.itemCount);
  const wishlistCount = useShop((state) => state.wishlistIds.length);
  const iconClass = "relative inline-flex size-10 items-center justify-center text-ink transition-opacity hover:opacity-70";

  return (
    <>
      <Link href={user ? "/account" : "/login"} className={cn(iconClass, "hidden sm:inline-flex")} aria-label={user ? `Account for ${user.name}` : "Sign in"}>
        <User className="size-[1.15rem]" strokeWidth={1.5} />
      </Link>
      <Link href="/wishlist" className={iconClass} aria-label={`Wishlist${wishlistCount ? `, ${wishlistCount} items` : ""}`}>
        <Heart className="size-[1.15rem]" strokeWidth={1.5} />
        {ready ? <Count value={wishlistCount} /> : null}
      </Link>
      <button type="button" onClick={() => setDrawerOpen(true)} className={iconClass} aria-label={`Bag${cartCount ? `, ${cartCount} items` : ""}`} data-testid="open-bag">
        <ShoppingBag className="size-[1.15rem]" strokeWidth={1.5} />
        {ready ? <Count value={cartCount} /> : null}
      </button>
    </>
  );
}
