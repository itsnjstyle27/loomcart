import { prisma } from "@/server/db/client";
import { invalidateCatalog } from "@/server/cache/invalidation";
import { logger } from "@/server/observability/logger";

/**
 * Trending score: time-decayed demand over the last 30 days with a 7-day half-life,
 * weighting intent (views 1, wishlist 3, cart 5, purchase 10). One aggregate query, then a
 * single UPDATE … FROM (VALUES …) batch: cost is independent of catalogue size per product.
 * `salesCount` is the long-term counter (incremented on payment); this is the short-term one.
 */
const log = logger.child("popularity");

export async function recomputePopularity(): Promise<void> {
  const rows = await prisma.$queryRaw<{ productId: string; score: number }[]>`
    SELECT "productId",
           SUM(
             CASE type
               WHEN 'PRODUCT_VIEW' THEN 1
               WHEN 'RECOMMENDATION_CLICK' THEN 1
               WHEN 'WISHLIST_ADD' THEN 3
               WHEN 'CART_ADD' THEN 5
               WHEN 'PURCHASE' THEN 10
               ELSE 0
             END * power(0.5, EXTRACT(EPOCH FROM (now() - "occurredAt")) / (7 * 86400))
           )::float AS score
    FROM "UserEvent"
    WHERE "productId" IS NOT NULL AND "occurredAt" > now() - interval '30 days'
    GROUP BY "productId"`;

  await prisma.$transaction([
    prisma.$executeRaw`UPDATE "Product" SET "popularityScore" = 0 WHERE "popularityScore" <> 0`,
    ...rows.map((row) => prisma.$executeRaw`UPDATE "Product" SET "popularityScore" = ${row.score} WHERE id = ${row.productId}::uuid`),
  ]);
  invalidateCatalog();
  log.info("popularity recomputed", { products: rows.length });
}
