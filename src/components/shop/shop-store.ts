"use client";

import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import { apiFetch, ApiError } from "@/lib/api-client";
import { emptyCart, type CartDTO } from "@/shared/types/commerce";

/**
 * Client shop state: header counts, cart drawer, wishlist hearts.
 *
 * A module-level store read with useSyncExternalStore, so any client island can subscribe,
 * including hearts rendered inside cached Server Component grids. It is hydrated once per
 * navigation by <ShopStateHydrator>, which streams in with the header's dynamic hole, and is
 * then updated from API responses. The server stays the source of truth: the store only
 * caches the last DTO the server returned.
 */
export type ShopUser = { name: string; email: string; isAdmin: boolean } | null;

export type ShopState = {
  ready: boolean;
  user: ShopUser;
  cart: CartDTO;
  wishlistIds: string[];
  drawerOpen: boolean;
  pending: Set<string>;
};

const GUEST_WISHLIST_KEY = "loomcart:wishlist:v2";
const uuid = /^[0-9a-f-]{36}$/i;

let state: ShopState = { ready: false, user: null, cart: emptyCart, wishlistIds: [], drawerOpen: false, pending: new Set() };
const serverState = state;
const listeners = new Set<() => void>();

function set(patch: Partial<ShopState>) {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useShop<T>(selector: (value: ShopState) => T): T {
  return useSyncExternalStore(
    subscribe,
    () => selector(state),
    () => selector(serverState),
  );
}

export function getShopState() {
  return state;
}

// ─── Guest wishlist (localStorage) ─────────────────────────────────────────────────────────

export function readGuestWishlist(): string[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(GUEST_WISHLIST_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string" && uuid.test(id)).slice(0, 100) : [];
  } catch {
    return [];
  }
}

function writeGuestWishlist(ids: string[]) {
  try {
    window.localStorage.setItem(GUEST_WISHLIST_KEY, JSON.stringify(ids.slice(0, 100)));
  } catch {
    // Storage disabled: the wishlist simply lasts for this page view.
  }
}

export function clearGuestWishlist() {
  try {
    window.localStorage.removeItem(GUEST_WISHLIST_KEY);
  } catch {
    /* ignore */
  }
}

// ─── Hydration ─────────────────────────────────────────────────────────────────────────────

export function hydrateShop(initial: { user: ShopUser; cart: CartDTO; wishlistIds: string[] }) {
  if (initial.user) clearGuestWishlist(); // merged into the account at sign-in
  set({
    ready: true,
    user: initial.user,
    cart: initial.cart,
    wishlistIds: initial.user ? initial.wishlistIds : readGuestWishlist(),
  });
}

// ─── Actions ───────────────────────────────────────────────────────────────────────────────

function withPending<T>(key: string, run: () => Promise<T>): Promise<T> {
  const pending = new Set(state.pending);
  pending.add(key);
  set({ pending });
  return run().finally(() => {
    const next = new Set(state.pending);
    next.delete(key);
    set({ pending: next });
  });
}

function reportError(error: unknown, fallback: string) {
  toast.error(error instanceof ApiError ? error.message : fallback);
}

export async function addToCart(input: {
  productId: string;
  variantId?: string;
  size?: string;
  color?: string;
  quantity?: number;
  recommendationRequestId?: string;
  productName?: string;
  openDrawer?: boolean;
}): Promise<boolean> {
  return withPending(`add:${input.productId}`, async () => {
    try {
      const cart = await apiFetch<CartDTO>("/api/cart", {
        method: "POST",
        body: {
          productId: input.productId,
          variantId: input.variantId,
          size: input.size,
          color: input.color,
          quantity: input.quantity ?? 1,
          recommendationRequestId: input.recommendationRequestId,
        },
      });
      set({ cart, drawerOpen: input.openDrawer ?? true });
      return true;
    } catch (error) {
      reportError(error, "We could not add that to your bag.");
      return false;
    }
  });
}

export async function updateCartLine(lineId: string, quantity: number) {
  return withPending(`line:${lineId}`, async () => {
    try {
      const cart = await apiFetch<CartDTO>(`/api/cart/items/${lineId}`, { method: "PATCH", body: { quantity } });
      set({ cart });
    } catch (error) {
      reportError(error, "We could not update that item.");
    }
  });
}

export async function removeCartLine(lineId: string) {
  return withPending(`line:${lineId}`, async () => {
    try {
      const cart = await apiFetch<CartDTO>(`/api/cart/items/${lineId}`, { method: "DELETE" });
      set({ cart });
    } catch (error) {
      reportError(error, "We could not remove that item.");
    }
  });
}

export async function applyCoupon(code: string): Promise<string | null> {
  try {
    const cart = await apiFetch<CartDTO>("/api/cart/coupon", { method: "POST", body: { code } });
    set({ cart });
    return null;
  } catch (error) {
    return error instanceof ApiError ? error.message : "That code could not be applied.";
  }
}

export async function removeCoupon() {
  try {
    set({ cart: await apiFetch<CartDTO>("/api/cart/coupon", { method: "DELETE" }) });
  } catch (error) {
    reportError(error, "We could not remove the code.");
  }
}

export function setCart(cart: CartDTO) {
  set({ cart });
}

export function setDrawerOpen(open: boolean) {
  set({ drawerOpen: open });
}

export async function toggleWishlist(productId: string, productName?: string) {
  const previous = state.wishlistIds;
  const saved = previous.includes(productId);
  const optimistic = saved ? state.wishlistIds.filter((id) => id !== productId) : [productId, ...state.wishlistIds];
  set({ wishlistIds: optimistic });
  if (!state.user) {
    writeGuestWishlist(optimistic);
    if (!saved) toast(`${productName ?? "Saved"} added to your wishlist`, { description: "Sign in to keep it across devices." });
    return;
  }
  try {
    const ids = saved
      ? await apiFetch<string[]>(`/api/wishlist/${productId}`, { method: "DELETE" })
      : await apiFetch<string[]>("/api/wishlist", { method: "POST", body: { productId } });
    set({ wishlistIds: ids });
    if (!saved) toast(`${productName ?? "Item"} saved to your wishlist`);
  } catch (error) {
    set({ wishlistIds: previous });
    reportError(error, "We could not update your wishlist.");
  }
}
