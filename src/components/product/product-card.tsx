import type { Route } from "next";
import Link from "next/link";
import { SmartImage } from "@/components/ui/smart-image";
import { Price } from "@/components/ui/misc";
import { WishlistButton } from "@/components/product/wishlist-button";
import { QuickAdd } from "@/components/product/quick-add";
import { discountPercent } from "@/shared/money";
import type { ProductCard as ProductCardData } from "@/shared/types/catalog";
import { cn } from "@/lib/utils";

/**
 * Product tile. Server-renderable (it sits inside cached grids); the heart and quick-add are
 * the only client islands. `data-product-id` lets wrappers (recommendation rails) observe
 * impressions and clicks without the card knowing about analytics.
 */
export function ProductCard({
  product,
  priority = false,
  explanation,
  sizes = "(min-width: 1280px) 24vw, (min-width: 768px) 32vw, 48vw",
  className,
}: {
  product: ProductCardData;
  priority?: boolean;
  explanation?: string;
  sizes?: string;
  className?: string;
}) {
  const discount = discountPercent(product.priceMinor, product.compareAtPriceMinor);
  const extraColors = Math.max(0, product.colors.length - 4);
  return (
    <article className={cn("group relative", className)} data-product-id={product.id} data-testid="product-card">
      <div className="relative aspect-[4/5] overflow-hidden bg-sand">
        <Link href={`/products/${product.slug}` as Route} className="absolute inset-0 z-[1]" aria-label={`${product.name} by ${product.brand.name}`} tabIndex={-1} />
        {product.image ? (
          <SmartImage
            src={product.image.url}
            alt={product.image.alt}
            fill
            sizes={sizes}
            priority={priority}
            className={cn("object-cover transition-[opacity,transform] duration-700 ease-out group-hover:scale-[1.025]", product.hoverImage && "group-hover:opacity-0")}
          />
        ) : null}
        {product.hoverImage ? (
          <SmartImage src={product.hoverImage.url} alt="" fill sizes={sizes} className="object-cover opacity-0 transition-opacity duration-700 ease-out group-hover:opacity-100" />
        ) : null}
        <div className="pointer-events-none absolute top-3 left-3 z-[2] flex flex-col items-start gap-1.5">
          {!product.inStock ? <span className="bg-canvas/90 px-2 py-1 text-[0.625rem] tracking-[0.12em] uppercase">Sold out</span> : null}
          {product.isNew && product.inStock ? <span className="bg-canvas/90 px-2 py-1 text-[0.625rem] tracking-[0.12em] uppercase">New</span> : null}
          {discount ? <span className="bg-accent px-2 py-1 text-[0.625rem] tracking-[0.12em] text-white uppercase">−{discount}%</span> : null}
        </div>
        <WishlistButton productId={product.id} productName={product.name} className="absolute top-2 right-2 z-[2]" />
        {product.inStock && product.sizes.length > 0 ? <QuickAdd productId={product.id} productName={product.name} sizes={product.sizes} /> : null}
      </div>
      <div className="pt-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="eyebrow truncate">{product.brand.name}</p>
            <h3 className="mt-1 truncate text-[0.875rem] leading-snug">
              <Link href={`/products/${product.slug}` as Route} className="hover:underline hover:underline-offset-4">
                {product.name}
              </Link>
            </h3>
          </div>
          <Price priceMinor={product.priceMinor} compareAtMinor={product.compareAtPriceMinor} className="shrink-0 flex-col items-end gap-0 text-right" />
        </div>
        <div className="mt-2 flex items-center gap-1.5">
          {product.colors.slice(0, 4).map((color) => (
            <span key={color.name} title={color.name} className="size-3 rounded-full border border-black/10" style={{ backgroundColor: color.hex }} />
          ))}
          {extraColors ? <span className="text-[0.6875rem] text-muted">+{extraColors}</span> : null}
          {product.colors.length > 1 ? <span className="sr-only">{product.colors.length} colours</span> : null}
        </div>
        {explanation ? <p className="mt-2 text-[0.6875rem] leading-snug text-muted">{explanation}</p> : null}
      </div>
    </article>
  );
}

export function ProductCardSkeleton() {
  return (
    <div aria-hidden>
      <div className="skeleton aspect-[4/5]" />
      <div className="skeleton mt-4 h-2.5 w-16" />
      <div className="skeleton mt-2 h-3.5 w-3/4" />
      <div className="skeleton mt-3 h-2.5 w-12" />
    </div>
  );
}
