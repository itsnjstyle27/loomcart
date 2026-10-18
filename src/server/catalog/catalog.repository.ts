import type { Prisma } from "@/generated/prisma/client";
import type { Db } from "@/server/db/client";
import { colorFamilyLabel, colorFamilies } from "@/shared/color-family";
import { effectiveSort, PAGE_SIZE, type ListingParams } from "@/shared/listing";
import type { CollectionSummary, Facets, FacetOption, ListingResult, NavCategory, ProductCard, ProductDetail, ReviewDTO, ReviewSummary } from "@/shared/types/catalog";
import { unsplashUrl } from "@/shared/images";
import { productCardSelect, productDetailSelect, toProductCard, toProductDetail, available } from "@/server/catalog/catalog.mappers";

/**
 * Catalog data access. Every catalog query in the app lives here; pages and services call
 * these functions (usually through the cached layer in catalog.queries.ts), never Prisma.
 */
const activeProduct: Prisma.ProductWhereInput = { status: "ACTIVE", publishedAt: { not: null } };

// ─── Taxonomy ──────────────────────────────────────────────────────────────────────────────

export async function findNavigation(db: Db): Promise<NavCategory[]> {
  const departments = await db.category.findMany({
    where: { parentId: null },
    orderBy: { sortOrder: "asc" },
    select: {
      slug: true,
      name: true,
      imageUrl: true,
      children: { orderBy: { sortOrder: "asc" }, select: { slug: true, name: true, imageUrl: true } },
    },
  });
  return departments.map((department) => ({
    ...department,
    imageUrl: department.imageUrl ? unsplashUrl(department.imageUrl) : null,
    children: department.children.map((child) => ({ ...child, imageUrl: child.imageUrl ? unsplashUrl(child.imageUrl) : null })),
  }));
}

/** A department slug expands to its children; a leaf slug is itself. */
export async function resolveCategoryIds(db: Db, slug: string): Promise<string[]> {
  const category = await db.category.findUnique({ where: { slug }, select: { id: true, children: { select: { id: true } } } });
  if (!category) return [];
  return category.children.length > 0 ? category.children.map((child) => child.id) : [category.id];
}

// ─── Listing ───────────────────────────────────────────────────────────────────────────────

type ResolvedScope = { categoryIds?: string[]; collectionProductIds?: string[]; searchIds?: string[] };

function scopeWhere(params: ListingParams, scope: ResolvedScope): Prisma.ProductWhereInput {
  const and: Prisma.ProductWhereInput[] = [activeProduct];
  if (scope.categoryIds) and.push({ categoryId: { in: scope.categoryIds } });
  if (scope.collectionProductIds) and.push({ id: { in: scope.collectionProductIds } });
  if (scope.searchIds) and.push({ id: { in: scope.searchIds } });
  if (params.for) and.push({ gender: { in: params.for === "women" ? ["WOMEN", "UNISEX"] : ["MEN", "UNISEX"] } });
  return { AND: and };
}

function filterWhere(params: ListingParams, brandIds: string[] | undefined): Prisma.ProductWhereInput[] {
  const and: Prisma.ProductWhereInput[] = [];
  if (brandIds) and.push({ brandId: { in: brandIds } });
  if (params.style.length) and.push({ style: { in: params.style } });
  if (params.minPrice !== undefined || params.maxPrice !== undefined) {
    and.push({
      priceMinor: {
        ...(params.minPrice !== undefined ? { gte: params.minPrice * 100 } : {}),
        ...(params.maxPrice !== undefined ? { lte: params.maxPrice * 100 } : {}),
      },
    });
  }
  if (params.sale) and.push({ compareAtPriceMinor: { not: null } });
  if (params.color.length || params.size.length) {
    // A product matches when one active variant has the colour AND the size AND is in
    // stock, so "black, size M" does not return a product whose only black is sold out in M.
    and.push({
      variants: {
        some: {
          isActive: true,
          ...(params.color.length ? { colorFamily: { in: params.color } } : {}),
          ...(params.size.length ? { size: { in: params.size } } : {}),
          stockQuantity: { gt: 0 },
        },
      },
    });
  }
  return and;
}

function orderBy(params: ListingParams): Prisma.ProductOrderByWithRelationInput[] {
  switch (effectiveSort(params)) {
    case "newest":
      return [{ publishedAt: "desc" }, { id: "desc" }];
    case "price-asc":
      return [{ priceMinor: "asc" }, { id: "asc" }];
    case "price-desc":
      return [{ priceMinor: "desc" }, { id: "desc" }];
    case "rating":
      return [{ ratingCount: "desc" }, { ratingSum: "desc" }, { id: "desc" }];
    default:
      return [{ popularityScore: "desc" }, { salesCount: "desc" }, { id: "desc" }];
  }
}

export async function listProducts(db: Db, params: ListingParams, scope: ResolvedScope): Promise<ListingResult> {
  const brandIds = params.brand.length
    ? (await db.brand.findMany({ where: { slug: { in: params.brand } }, select: { id: true } })).map((brand) => brand.id)
    : undefined;
  const where: Prisma.ProductWhereInput = { AND: [scopeWhere(params, scope), ...filterWhere(params, brandIds)] };
  const page = params.page;
  const sort = effectiveSort(params);

  if (sort === "relevance" && scope.searchIds) {
    // Keep the search engine's ranking: filter the ranked ids, then paginate in rank order.
    const matching = new Set((await db.product.findMany({ where, select: { id: true } })).map((row) => row.id));
    const ranked = scope.searchIds.filter((id) => matching.has(id));
    const pageIds = ranked.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    const items = await findProductCardsByIds(db, pageIds);
    return { items, total: ranked.length, page, pageSize: PAGE_SIZE, pageCount: Math.max(1, Math.ceil(ranked.length / PAGE_SIZE)) };
  }

  const [rows, total] = await Promise.all([
    db.product.findMany({ where, orderBy: orderBy(params), skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE, select: productCardSelect }),
    db.product.count({ where }),
  ]);
  const now = Date.now();
  return { items: rows.map((row) => toProductCard(row, now)), total, page, pageSize: PAGE_SIZE, pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE)) };
}

/** Facet options available in the current scope (category / collection / search / audience). */
export async function findFacets(db: Db, params: ListingParams, scope: ResolvedScope): Promise<Facets> {
  const rows = await db.product.findMany({
    where: scopeWhere(params, scope),
    select: {
      style: true,
      priceMinor: true,
      brand: { select: { slug: true, name: true } },
      category: { select: { slug: true, name: true } },
      variants: { where: { isActive: true }, select: { colorFamily: true, size: true, sizeSort: true } },
    },
  });

  const tally = <K extends string>(map: Map<K, { label: string; count: number; order: number }>, key: K, label: string, order = 0) => {
    const entry = map.get(key);
    if (entry) entry.count += 1;
    else map.set(key, { label, count: 1, order });
  };
  const brands = new Map<string, { label: string; count: number; order: number }>();
  const categories = new Map<string, { label: string; count: number; order: number }>();
  const styles = new Map<string, { label: string; count: number; order: number }>();
  const colors = new Map<string, { label: string; count: number; order: number }>();
  const sizes = new Map<string, { label: string; count: number; order: number }>();
  let min = Number.POSITIVE_INFINITY;
  let max = 0;

  for (const row of rows) {
    tally(brands, row.brand.slug, row.brand.name);
    tally(categories, row.category.slug, row.category.name);
    tally(styles, row.style, row.style.charAt(0).toUpperCase() + row.style.slice(1));
    for (const family of new Set(row.variants.map((variant) => variant.colorFamily))) {
      tally(colors, family, colorFamilyLabel(family), colorFamilies.findIndex((item) => item.slug === family));
    }
    const seenSizes = new Set<string>();
    for (const variant of row.variants) {
      if (seenSizes.has(variant.size)) continue;
      seenSizes.add(variant.size);
      // Group size systems: letters, then waists, then shoes, then one-size.
      const group = /^UK/.test(variant.size) ? 300 : /^\d+$/.test(variant.size) ? 200 : variant.size === "One Size" ? 400 : 100;
      tally(sizes, variant.size, variant.size, group + variant.sizeSort);
    }
    min = Math.min(min, row.priceMinor);
    max = Math.max(max, row.priceMinor);
  }

  const toOptions = (map: Map<string, { label: string; count: number; order: number }>, sortBy: "label" | "order"): FacetOption[] =>
    [...map.entries()]
      .sort((a, b) => (sortBy === "order" ? a[1].order - b[1].order : a[1].label.localeCompare(b[1].label)))
      .map(([value, entry]) => ({ value, label: entry.label, count: entry.count }));

  return {
    categories: toOptions(categories, "label"),
    brands: toOptions(brands, "label"),
    colors: toOptions(colors, "order").map((option) => ({ ...option, swatch: colorFamilies.find((family) => family.slug === option.value)?.swatch })),
    sizes: toOptions(sizes, "order"),
    styles: toOptions(styles, "label"),
    price: { min: Number.isFinite(min) ? Math.floor(min / 100) : 0, max: Math.ceil(max / 100) },
  };
}

// ─── Products ──────────────────────────────────────────────────────────────────────────────

/** Cards in the order of `ids` (recommendations, recently viewed and wishlists rely on order). */
export async function findProductCardsByIds(db: Db, ids: string[]): Promise<ProductCard[]> {
  if (ids.length === 0) return [];
  const rows = await db.product.findMany({ where: { ...activeProduct, id: { in: ids } }, select: productCardSelect });
  const now = Date.now();
  const byId = new Map(rows.map((row) => [row.id, toProductCard(row, now)]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

export async function findProductDetailBySlug(db: Db, slug: string): Promise<ProductDetail | null> {
  const row = await db.product.findFirst({ where: { ...activeProduct, slug }, select: productDetailSelect });
  return row ? toProductDetail(row) : null;
}

export async function findActiveProductSlugs(db: Db, limit = 1_000): Promise<{ slug: string; updatedAt: Date }[]> {
  return db.product.findMany({ where: activeProduct, select: { slug: true, updatedAt: true }, orderBy: { popularityScore: "desc" }, take: limit });
}

type Rail = "new" | "trending" | "bestsellers" | "sale";

export async function findRail(db: Db, rail: Rail, limit: number): Promise<ProductCard[]> {
  const where: Prisma.ProductWhereInput = rail === "sale" ? { ...activeProduct, compareAtPriceMinor: { not: null } } : activeProduct;
  const order: Prisma.ProductOrderByWithRelationInput[] =
    rail === "new"
      ? [{ publishedAt: "desc" }]
      : rail === "trending"
        ? [{ popularityScore: "desc" }]
        : rail === "bestsellers"
          ? [{ salesCount: "desc" }]
          : [{ popularityScore: "desc" }];
  const rows = await db.product.findMany({
    where: { ...where, variants: { some: { isActive: true, stockQuantity: { gt: 0 } } } },
    orderBy: [...order, { id: "desc" }],
    take: limit,
    select: productCardSelect,
  });
  const now = Date.now();
  return rows.map((row) => toProductCard(row, now));
}

/** Same leaf category first, then same style elsewhere: "more like this". */
export async function findRelated(db: Db, productId: string, limit: number): Promise<ProductCard[]> {
  const product = await db.product.findUnique({ where: { id: productId }, select: { categoryId: true, style: true, gender: true } });
  if (!product) return [];
  const sameCategory = await db.product.findMany({
    where: { ...activeProduct, categoryId: product.categoryId, id: { not: productId } },
    orderBy: { popularityScore: "desc" },
    take: limit,
    select: productCardSelect,
  });
  const remaining = limit - sameCategory.length;
  const sameStyle =
    remaining > 0
      ? await db.product.findMany({
          where: { ...activeProduct, style: product.style, categoryId: { not: product.categoryId }, id: { not: productId } },
          orderBy: { popularityScore: "desc" },
          take: remaining,
          select: productCardSelect,
        })
      : [];
  const now = Date.now();
  return [...sameCategory, ...sameStyle].map((row) => toProductCard(row, now));
}

/** Live (uncached) availability for ids that came out of a cache, e.g. recommendations. */
export async function findAvailability(db: Db, productIds: string[]): Promise<Map<string, boolean>> {
  if (productIds.length === 0) return new Map();
  const rows = await db.product.findMany({
    where: { id: { in: productIds } },
    select: { id: true, status: true, variants: { where: { isActive: true }, select: { stockQuantity: true, reservedQuantity: true } } },
  });
  return new Map(rows.map((row) => [row.id, row.status === "ACTIVE" && row.variants.some((variant) => available(variant) > 0)]));
}

// ─── Collections ───────────────────────────────────────────────────────────────────────────

export async function findCollections(db: Db, featuredOnly: boolean): Promise<CollectionSummary[]> {
  const rows = await db.collection.findMany({
    where: featuredOnly ? { isFeatured: true } : {},
    orderBy: { sortOrder: "asc" },
    select: { slug: true, title: true, eyebrow: true, description: true, imageUrl: true, _count: { select: { products: true } } },
  });
  return rows.map((row) => ({
    slug: row.slug,
    title: row.title,
    eyebrow: row.eyebrow,
    description: row.description,
    imageUrl: row.imageUrl ? unsplashUrl(row.imageUrl) : null,
    productCount: row._count.products,
  }));
}

export async function findCollectionProductIds(db: Db, slug: string): Promise<string[] | null> {
  const collection = await db.collection.findUnique({
    where: { slug },
    select: { products: { orderBy: { position: "asc" }, select: { productId: true } } },
  });
  return collection ? collection.products.map((item) => item.productId) : null;
}

export async function findCollectionBySlug(db: Db, slug: string): Promise<CollectionSummary | null> {
  return (await findCollections(db, false)).find((collection) => collection.slug === slug) ?? null;
}

// ─── Reviews ───────────────────────────────────────────────────────────────────────────────

export async function findReviews(db: Db, productId: string, take = 10): Promise<{ summary: ReviewSummary; reviews: ReviewDTO[] }> {
  const [groups, fits, rows] = await Promise.all([
    db.review.groupBy({ by: ["rating"], where: { productId, status: "PUBLISHED" }, _count: { _all: true } }),
    db.review.groupBy({ by: ["fitFeedback"], where: { productId, status: "PUBLISHED", fitFeedback: { not: null } }, _count: { _all: true } }),
    db.review.findMany({
      where: { productId, status: "PUBLISHED" },
      orderBy: { createdAt: "desc" },
      take,
      select: { id: true, rating: true, title: true, body: true, fitFeedback: true, isVerifiedPurchase: true, createdAt: true, user: { select: { name: true } } },
    }),
  ]);
  const distribution: ReviewSummary["distribution"] = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let sum = 0;
  let count = 0;
  for (const group of groups) {
    const rating = group.rating as 1 | 2 | 3 | 4 | 5;
    distribution[rating] = group._count._all;
    sum += group.rating * group._count._all;
    count += group._count._all;
  }
  const fitCount = (value: string) => fits.find((group) => group.fitFeedback === value)?._count._all ?? 0;
  return {
    summary: {
      average: count > 0 ? Math.round((sum / count) * 10) / 10 : null,
      count,
      distribution,
      fit: { small: fitCount("small"), true: fitCount("true"), large: fitCount("large") },
    },
    reviews: rows.map((row) => ({
      id: row.id,
      rating: row.rating,
      title: row.title,
      body: row.body,
      fitFeedback: row.fitFeedback,
      // First name + initial only: reviews are public.
      authorName: abbreviateName(row.user.name),
      isVerifiedPurchase: row.isVerifiedPurchase,
      createdAt: row.createdAt.toISOString(),
    })),
  };
}

export function abbreviateName(name: string): string {
  const [first = "", last = ""] = name.trim().split(/\s+/);
  return last ? `${first} ${last.charAt(0)}.` : first;
}
