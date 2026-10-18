"use client";

import { addToCart, useShop } from "@/components/shop/shop-store";
import { recommendationFor } from "@/lib/tracking";

/**
 * Hover quick-add (pointer devices). Sends only product + size; the server resolves the
 * variant, checks stock and prices the line.
 */
export function QuickAdd({ productId, productName, sizes }: { productId: string; productName: string; sizes: string[] }) {
  const pending = useShop((state) => state.pending.has(`add:${productId}`));
  if (sizes.length === 1) {
    return (
      <div className="absolute inset-x-3 bottom-3 z-[2] hidden translate-y-2 opacity-0 transition-all duration-300 group-hover:translate-y-0 group-hover:opacity-100 focus-within:translate-y-0 focus-within:opacity-100 [@media(hover:hover)]:block">
        <button
          type="button"
          disabled={pending}
          onClick={() => addToCart({ productId, size: sizes[0], productName, recommendationRequestId: recommendationFor(productId) })}
          className="w-full bg-canvas/95 py-3 text-[0.6875rem] font-medium tracking-[0.14em] uppercase backdrop-blur transition-colors hover:bg-ink hover:text-paper disabled:opacity-60"
        >
          {pending ? "Adding…" : "Quick add"}
        </button>
      </div>
    );
  }
  return (
    <div className="absolute inset-x-3 bottom-3 z-[2] hidden translate-y-2 bg-canvas/95 p-3 opacity-0 backdrop-blur transition-all duration-300 group-hover:translate-y-0 group-hover:opacity-100 focus-within:translate-y-0 focus-within:opacity-100 [@media(hover:hover)]:block">
      <p className="mb-2 text-[0.625rem] tracking-[0.14em] text-muted uppercase">{pending ? "Adding…" : "Quick add"}</p>
      <div className="flex flex-wrap gap-1">
        {sizes.map((size) => (
          <button
            key={size}
            type="button"
            disabled={pending}
            onClick={() => addToCart({ productId, size, productName, recommendationRequestId: recommendationFor(productId) })}
            className="min-w-9 border border-line-strong px-2 py-1.5 text-[0.6875rem] tabular-nums transition-colors hover:border-ink hover:bg-ink hover:text-paper disabled:opacity-50"
            aria-label={`Add ${productName} in size ${size}`}
          >
            {size.replace("UK ", "")}
          </button>
        ))}
      </div>
    </div>
  );
}
