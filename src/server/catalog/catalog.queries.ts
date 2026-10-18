import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { prisma } from "@/server/db/client";
import { tags } from "@/server/cache/invalidation";
import * as repo from "@/server/catalog/catalog.repository";
import { getSearchProvider } from "@/server/catalog/search";
import type { ListingParams } from "@/shared/listing";
import type { Facets, ListingResult, ProductCard } from "@/shared/types/catalog";

/**
 * Cached read layer for Server Components (`use cache`, Next 16 Cache Components).
 *
 * Shared catalog data is identical for every visitor, so it is cached on the server and
 * becomes part of prerendered static shells. Each entry is tagged so admin edits and stock
 * movements can invalidate precisely (see server/cache/invalidation.ts). Arguments are part
 * of the cache key, which is why listing params are passed as a plain object.
 *
 * Nothing user-specific is cached here; personalised reads live behind Suspense.
 */

export async function getNavigation() {
  "use cache";
  cacheLife("catalog");
  cacheTag(tags.taxonomy);
  return repo.findNavigation(prisma);
}

export async function getProductDetail(slug: string) {
  "use cache";
  cacheLife("catalog");
  cacheTag(tags.productSlug(slug), tags.catalog);
  const product = await repo.findProductDetailBySlug(prisma, slug);
  if (product) cacheTag(tags.product(product.id));
  return product;
}

export async function getProductCards(ids: string[]): Promise<ProductCard[]> {
  "use cache";
  cacheLife("catalog");
  cacheTag(tags.catalog, ...ids.slice(0, 50).map(tags.product));
  return repo.findProductCardsByIds(prisma, ids);
}

async function resolveScope(params: ListingParams) {
  const [categoryIds, collectionProductIds, hits] = await Promise.all([
    params.category ? repo.resolveCategoryIds(prisma, params.category) : Promise.resolve(undefined),
    params.collection ? repo.findCollectionProductIds(prisma, params.collection) : Promise.resolve(undefined),
    params.q ? getSearchProvider().search(params.q) : Promise.resolve(undefined),
  ]);
  return {
    categoryIds,
    collectionProductIds: collectionProductIds ?? undefined,
    searchIds: hits?.map((hit) => hit.id),
  };
}

export async function getListing(params: ListingParams): Promise<ListingResult> {
  "use cache";
  cacheLife("catalog");
  cacheTag(tags.catalog);
  return repo.listProducts(prisma, params, await resolveScope(params));
}

export async function getFacets(params: Pick<ListingParams, "q" | "category" | "collection" | "for">): Promise<Facets> {
  "use cache";
  cacheLife("catalog");
  cacheTag(tags.catalog);
  const full: ListingParams = { ...params, brand: [], color: [], size: [], style: [], sale: false, page: 1, minPrice: undefined, maxPrice: undefined, sort: undefined };
  return repo.findFacets(prisma, full, await resolveScope(full));
}

export async function getRail(rail: "new" | "trending" | "bestsellers" | "sale", limit = 8) {
  "use cache";
  cacheLife("merchandising");
  cacheTag(tags.catalog);
  return repo.findRail(prisma, rail, limit);
}

export async function getRelatedProducts(productId: string, limit = 8) {
  "use cache";
  cacheLife("catalog");
  cacheTag(tags.catalog, tags.product(productId));
  return repo.findRelated(prisma, productId, limit);
}

export async function getCollections(featuredOnly = true) {
  "use cache";
  cacheLife("catalog");
  cacheTag(tags.collections);
  return repo.findCollections(prisma, featuredOnly);
}

export async function getCollection(slug: string) {
  "use cache";
  cacheLife("catalog");
  cacheTag(tags.collections);
  return repo.findCollectionBySlug(prisma, slug);
}

export async function getReviews(productId: string) {
  "use cache";
  cacheLife("catalog");
  cacheTag(tags.reviews(productId));
  return repo.findReviews(prisma, productId);
}

export async function getStaticProductSlugs(limit: number) {
  "use cache";
  cacheLife("catalog");
  cacheTag(tags.catalog);
  return (await repo.findActiveProductSlugs(prisma, limit)).map((row) => ({ slug: row.slug, updatedAt: row.updatedAt.toISOString() }));
}
