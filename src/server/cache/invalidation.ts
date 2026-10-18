import { revalidateTag } from "next/cache";
import { logger } from "@/server/observability/logger";

/**
 * Cache tags used by `use cache` scopes, and the single place that invalidates them.
 * Services call these helpers instead of next/cache directly, so they stay runnable from
 * scripts, the job worker and tests (where there is no Next request scope and the call is a
 * logged no-op).
 *
 *  - Lists (grids, rails, facets): stale-while-revalidate ('max'). A sold-out badge appearing
 *    one request late is acceptable; cart and checkout always read live stock anyway.
 *  - A single product after a stock or content change: { expire: 0 }, so the next PDP view
 *    blocks on fresh data rather than showing a stale "in stock".
 */
export const tags = {
  catalog: "catalog",
  taxonomy: "taxonomy",
  collections: "collections",
  product: (id: string) => `product:${id}`,
  productSlug: (slug: string) => `product-slug:${slug}`,
  reviews: (productId: string) => `reviews:${productId}`,
} as const;

const log = logger.child("cache");

function safeRevalidate(tag: string, profile: "max" | { expire: number }) {
  try {
    revalidateTag(tag, profile);
  } catch (error) {
    // Outside a Next.js request (scripts, worker, tests): nothing is cached in this process.
    log.debug("revalidateTag skipped outside request scope", { tag, error: error instanceof Error ? error.message : String(error) });
  }
}

export function invalidateProducts(products: { id: string; slug?: string }[], options: { listings?: boolean } = {}) {
  for (const product of products) {
    safeRevalidate(tags.product(product.id), { expire: 0 });
    if (product.slug) safeRevalidate(tags.productSlug(product.slug), { expire: 0 });
  }
  if (options.listings !== false) safeRevalidate(tags.catalog, "max");
}

export function invalidateCatalog() {
  safeRevalidate(tags.catalog, "max");
  safeRevalidate(tags.taxonomy, "max");
  safeRevalidate(tags.collections, "max");
}

export function invalidateReviews(productId: string) {
  safeRevalidate(tags.reviews(productId), { expire: 0 });
  safeRevalidate(tags.product(productId), "max");
}
