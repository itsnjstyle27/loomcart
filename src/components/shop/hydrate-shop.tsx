"use client";

import { useLayoutEffect } from "react";
import { hydrateShop, type ShopUser } from "@/components/shop/shop-store";
import type { CartDTO } from "@/shared/types/commerce";

export function HydrateShop({ initial }: { initial: { user: ShopUser; cart: CartDTO; wishlistIds: string[] } }) {
  useLayoutEffect(() => {
    hydrateShop(initial);
  }, [initial]);
  return null;
}
