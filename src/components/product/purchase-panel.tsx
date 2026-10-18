"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Ruler } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Price } from "@/components/ui/misc";
import { WishlistButton } from "@/components/product/wishlist-button";
import { SizeGuide } from "@/components/product/size-guide";
import { useColorSelection } from "@/components/product/product-selection";
import { addToCart, useShop } from "@/components/shop/shop-store";
import { recommendationFor } from "@/lib/tracking";
import type { ProductDetail } from "@/shared/types/catalog";
import { cn } from "@/lib/utils";

/**
 * Variant picker + add to bag. Availability shown here comes from the cached product (it may
 * be a moment old); the server re-checks stock on add, so a race simply returns a friendly
 * "just sold out" instead of overselling.
 */
export function PurchasePanel({ product }: { product: ProductDetail }) {
  const router = useRouter();
  const { color, setColor } = useColorSelection();
  const [size, setSize] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState(false);
  const pending = useShop((state) => state.pending.has(`add:${product.id}`));

  const sizes = useMemo(() => [...new Set(product.variants.map((variant) => variant.size))], [product.variants]);
  const variantsForColor = useMemo(() => product.variants.filter((variant) => variant.colorName === color), [product.variants, color]);
  const selected = variantsForColor.find((variant) => variant.size === size) ?? null;
  const oneSize = sizes.length === 1;
  const effectiveVariant = selected ?? (oneSize ? variantsForColor[0] ?? null : null);
  const priceMinor = effectiveVariant?.priceMinor ?? Math.min(...variantsForColor.map((variant) => variant.priceMinor), product.priceMinor);
  const colorSoldOut = variantsForColor.every((variant) => variant.stockLevel === "out");

  const submit = async (buyNow: boolean) => {
    const variant = effectiveVariant;
    if (!variant) {
      setError("Please choose a size.");
      return;
    }
    if (variant.stockLevel === "out") return;
    setError(null);
    const ok = await addToCart({
      productId: product.id,
      variantId: variant.id,
      productName: product.name,
      recommendationRequestId: recommendationFor(product.id),
      openDrawer: !buyNow,
    });
    if (ok) {
      setAdded(true);
      setTimeout(() => setAdded(false), 2_000);
      if (buyNow) router.push("/checkout");
    }
  };

  return (
    <div className="flex flex-col">
      <p className="eyebrow">{product.brand.name}</p>
      <h1 className="display mt-3 text-4xl leading-[1.02] sm:text-5xl">{product.name}</h1>
      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2">
        <Price priceMinor={priceMinor} compareAtMinor={product.compareAtPriceMinor} size="lg" />
        {product.ratingAverage !== null ? (
          <a href="#reviews" className="text-xs text-muted underline-offset-4 hover:underline">
            ★ {product.ratingAverage.toFixed(1)} · {product.ratingCount} reviews
          </a>
        ) : null}
      </div>
      <p className="mt-1 text-xs text-muted">Inclusive of all taxes</p>

      {/* Colour */}
      <fieldset className="mt-8">
        <legend className="text-xs">
          <span className="tracking-[0.12em] text-muted uppercase">Colour</span> <span className="ml-1 text-ink">{color}</span>
        </legend>
        <div className="mt-3 flex flex-wrap gap-2.5" role="radiogroup" aria-label="Colour">
          {product.colors.map((option) => {
            const soldOut = product.variants.filter((variant) => variant.colorName === option.name).every((variant) => variant.stockLevel === "out");
            return (
              <button
                key={option.name}
                type="button"
                role="radio"
                aria-checked={color === option.name}
                aria-label={`${option.name}${soldOut ? " (sold out)" : ""}`}
                title={option.name}
                onClick={() => {
                  setColor(option.name);
                  setSize(null);
                }}
                className={cn(
                  "relative size-9 rounded-full border border-black/10 transition-shadow",
                  color === option.name ? "ring-1 ring-ink ring-offset-[3px] ring-offset-paper" : "hover:ring-1 hover:ring-line-strong hover:ring-offset-[3px] hover:ring-offset-paper",
                  soldOut && "opacity-40",
                )}
                style={{ backgroundColor: option.hex }}
              >
                {soldOut ? <span className="absolute inset-0 m-auto h-px w-full rotate-45 bg-ink/60" aria-hidden /> : null}
              </button>
            );
          })}
        </div>
      </fieldset>

      {/* Size */}
      {!oneSize ? (
        <fieldset className="mt-7">
          <div className="flex items-center justify-between">
            <legend className="text-xs tracking-[0.12em] text-muted uppercase">Size</legend>
            <SizeGuide kind={product.sizeChart} productName={product.name}>
              <button type="button" className="flex items-center gap-1.5 text-xs underline underline-offset-4">
                <Ruler className="size-3.5" strokeWidth={1.5} /> Size guide
              </button>
            </SizeGuide>
          </div>
          <div className="mt-3 grid grid-cols-5 gap-1.5" role="radiogroup" aria-label="Size">
            {sizes.map((value) => {
              const variant = variantsForColor.find((item) => item.size === value);
              const out = !variant || variant.stockLevel === "out";
              return (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={size === value}
                  aria-disabled={out}
                  onClick={() => {
                    if (out) return;
                    setSize(value);
                    setError(null);
                  }}
                  className={cn(
                    "relative h-12 border text-sm tabular-nums transition-colors",
                    size === value ? "border-ink bg-ink text-paper" : out ? "cursor-not-allowed border-line text-faint line-through" : "border-line-strong hover:border-ink",
                  )}
                  data-testid={`size-${value}`}
                >
                  {value.replace("UK ", "")}
                  {variant?.stockLevel === "low" && size !== value ? <span className="absolute top-1 right-1 size-1.5 rounded-full bg-warning" aria-hidden /> : null}
                </button>
              );
            })}
          </div>
          <p className="mt-3 min-h-5 text-xs" aria-live="polite">
            {error ? (
              <span className="text-danger">{error}</span>
            ) : selected?.stockLevel === "low" ? (
              <span className="text-warning">Only {selected.lowStockCount} left in {selected.size}</span>
            ) : selected ? (
              <span className="text-success">In stock, ready to ship</span>
            ) : colorSoldOut ? (
              <span className="text-danger">This colour has sold out</span>
            ) : null}
          </p>
        </fieldset>
      ) : (
        <p className="mt-6 text-xs">{effectiveVariant?.stockLevel === "out" ? <span className="text-danger">Sold out</span> : effectiveVariant?.stockLevel === "low" ? <span className="text-warning">Only {effectiveVariant.lowStockCount} left</span> : <span className="text-success">In stock, ready to ship</span>}</p>
      )}

      <div className="mt-6 grid grid-cols-[1fr_auto] gap-2">
        <Button size="lg" onClick={() => submit(false)} loading={pending} disabled={colorSoldOut} data-testid="add-to-bag">
          {added ? (
            <>
              <Check className="size-4" /> Added
            </>
          ) : colorSoldOut ? (
            "Sold out"
          ) : (
            "Add to bag"
          )}
        </Button>
        <WishlistButton productId={product.id} productName={product.name} variant="full" />
      </div>
      <Button size="lg" variant="secondary" className="mt-2" onClick={() => submit(true)} disabled={pending || colorSoldOut}>
        Buy now
      </Button>
    </div>
  );
}
