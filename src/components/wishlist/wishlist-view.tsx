"use client";

import type { Route } from "next";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Heart } from "lucide-react";
import { useShop, addToCart, toggleWishlist } from "@/components/shop/shop-store";
import { apiFetch } from "@/lib/api-client";
import { SmartImage } from "@/components/ui/smart-image";
import { Button } from "@/components/ui/button";
import { EmptyState, Price } from "@/components/ui/misc";
import type { ProductCard } from "@/shared/types/catalog";

type Entry = { product: ProductCard; available: boolean };

/**
 * Wishlist for accounts (server, with live availability) and guests (ids in localStorage,
 * hydrated through the public cards endpoint). Sold-out items stay visible but cannot be
 * moved to the bag.
 */
export function WishlistView() {
  const ready = useShop((state) => state.ready);
  const user = useShop((state) => state.user);
  const ids = useShop((state) => state.wishlistIds);
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [sizeFor, setSizeFor] = useState<Record<string, string>>({});

  const key = ids.join(",");
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    const load = async () => {
      if (ids.length === 0) return setEntries([]);
      const data = user
        ? await apiFetch<Entry[]>("/api/wishlist")
        : (await apiFetch<{ items: ProductCard[] }>(`/api/products?ids=${ids.join(",")}`)).items.map((product) => ({ product, available: product.inStock }));
      if (!cancelled) setEntries(data);
    };
    void load().catch(() => !cancelled && setEntries([]));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload when the id set changes
  }, [ready, user, key]);

  if (!ready || entries === null) {
    return (
      <div className="mt-10 grid grid-cols-2 gap-6 md:grid-cols-4" aria-busy="true">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="skeleton aspect-[4/5]" />
        ))}
      </div>
    );
  }
  if (entries.length === 0) {
    return (
      <EmptyState
        icon={<Heart />}
        title="Nothing saved yet"
        description="Tap the heart on anything you love and it will wait for you here."
        action={
          <Button asChild>
            <Link href="/products">Start browsing</Link>
          </Button>
        }
      />
    );
  }
  return (
    <>
      {!user ? (
        <p className="mt-4 text-sm text-muted">
          Saved on this device.{" "}
          <Link href="/login?next=/wishlist" className="text-ink underline underline-offset-4">
            Sign in
          </Link>{" "}
          to keep your wishlist everywhere.
        </p>
      ) : null}
      <ul className="mt-10 grid grid-cols-2 gap-x-4 gap-y-12 md:grid-cols-3 lg:grid-cols-4 lg:gap-x-6">
        {entries.map(({ product, available }) => {
          const chosen = sizeFor[product.id] ?? (product.sizes.length === 1 ? product.sizes[0] : undefined);
          return (
            <li key={product.id} data-testid="wishlist-item">
              <Link href={`/products/${product.slug}` as Route} className="relative block aspect-[4/5] overflow-hidden bg-sand">
                {product.image ? <SmartImage src={product.image.url} alt={product.image.alt} fill sizes="(min-width: 1024px) 24vw, 48vw" className="object-cover" /> : null}
                {!available ? <span className="absolute top-3 left-3 bg-canvas/90 px-2 py-1 text-[0.625rem] tracking-[0.12em] uppercase">Sold out</span> : null}
              </Link>
              <p className="eyebrow mt-3">{product.brand.name}</p>
              <p className="mt-1 text-sm">{product.name}</p>
              <Price priceMinor={product.priceMinor} compareAtMinor={product.compareAtPriceMinor} className="mt-1" />
              {available ? (
                <div className="mt-3 flex gap-1.5">
                  {product.sizes.length > 1 ? (
                    <select
                      aria-label={`Size for ${product.name}`}
                      value={chosen ?? ""}
                      onChange={(event) => setSizeFor((current) => ({ ...current, [product.id]: event.target.value }))}
                      className="h-9 flex-1 border border-line-strong bg-canvas px-2 text-xs"
                    >
                      <option value="">Size</option>
                      {product.sizes.map((size) => (
                        <option key={size} value={size}>
                          {size}
                        </option>
                      ))}
                    </select>
                  ) : null}
                  <Button
                    size="sm"
                    disabled={!chosen}
                    onClick={async () => {
                      if (chosen && (await addToCart({ productId: product.id, size: chosen, productName: product.name }))) await toggleWishlist(product.id);
                    }}
                  >
                    Move to bag
                  </Button>
                </div>
              ) : (
                <p className="mt-3 text-xs text-muted">We will keep it here in case it returns.</p>
              )}
              <button type="button" onClick={() => toggleWishlist(product.id, product.name)} className="mt-2 text-xs text-muted underline underline-offset-4 hover:text-ink">
                Remove
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}
