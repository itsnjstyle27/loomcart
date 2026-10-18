import type { Db } from "@/server/db/client";
import type { ProductAttributes } from "@/server/personalization/features";
import type { Candidate } from "@/server/personalization/engine/types";
import { available } from "@/server/catalog/catalog.mappers";

/**
 * Product → feature attributes, loaded in one query per batch (never per product: no N+1).
 */
const attributeSelect = {
  id: true,
  name: true,
  style: true,
  fit: true,
  gender: true,
  priceMinor: true,
  tags: true,
  publishedAt: true,
  popularityScore: true,
  salesCount: true,
  brand: { select: { slug: true, name: true } },
  category: { select: { slug: true, name: true, parent: { select: { slug: true } } } },
  variants: { where: { isActive: true }, select: { colorFamily: true, size: true, stockQuantity: true, reservedQuantity: true } },
} as const;

type AttributeRow = {
  id: string;
  name: string;
  style: string;
  fit: string | null;
  gender: string;
  priceMinor: number;
  tags: string[];
  publishedAt: Date | null;
  popularityScore: number;
  salesCount: number;
  brand: { slug: string; name: string };
  category: { slug: string; name: string; parent: { slug: string } | null };
  variants: { colorFamily: string; size: string; stockQuantity: number; reservedQuantity: number }[];
};

function toAttributes(row: AttributeRow): ProductAttributes {
  return {
    id: row.id,
    categorySlug: row.category.slug,
    departmentSlug: row.category.parent?.slug ?? null,
    brandSlug: row.brand.slug,
    style: row.style,
    fit: row.fit,
    gender: row.gender,
    priceMinor: row.priceMinor,
    tags: row.tags,
    colorFamilies: [...new Set(row.variants.map((variant) => variant.colorFamily))],
  };
}

export async function loadAttributes(db: Db, ids: string[]): Promise<Map<string, ProductAttributes & { name: string }>> {
  if (ids.length === 0) return new Map();
  const rows = (await db.product.findMany({ where: { id: { in: [...new Set(ids)] } }, select: attributeSelect })) as AttributeRow[];
  return new Map(rows.map((row) => [row.id, { ...toAttributes(row), name: row.name }]));
}

export async function loadCategoryAndBrandSlugs(db: Db, input: { categoryId?: string | null; brandId?: string | null }) {
  const [category, brand] = await Promise.all([
    input.categoryId ? db.category.findUnique({ where: { id: input.categoryId }, select: { slug: true } }) : null,
    input.brandId ? db.brand.findUnique({ where: { id: input.brandId }, select: { slug: true } }) : null,
  ]);
  return { categorySlug: category?.slug, brandSlug: brand?.slug };
}

/**
 * Candidate generation. Pulls the in-stock catalogue slice a strategy may rank:
 *   - everything in the shopper's preferred categories / styles / brands (affinity pool)
 *   - the most popular and the newest products (prior + cold start + exploration pool)
 * bounded by `limit` per pool, so the cost stays flat as the catalogue grows; at very large
 * scale this is where an ANN/vector index or a precomputed item-to-item table plugs in.
 */
export async function loadCandidates(
  db: Db,
  preferences: { categories: string[]; styles: string[]; brands: string[] },
  limit = 200,
  now = Date.now(),
): Promise<Candidate[]> {
  const inStock = { variants: { some: { isActive: true, stockQuantity: { gt: 0 } } } };
  const base = { status: "ACTIVE" as const, publishedAt: { not: null }, ...inStock };
  const hasPreferences = preferences.categories.length + preferences.styles.length + preferences.brands.length > 0;
  const [affinity, popular, fresh] = await Promise.all([
    hasPreferences
      ? db.product.findMany({
          where: {
            ...base,
            OR: [
              ...(preferences.categories.length ? [{ category: { slug: { in: preferences.categories } } }] : []),
              ...(preferences.styles.length ? [{ style: { in: preferences.styles } }] : []),
              ...(preferences.brands.length ? [{ brand: { slug: { in: preferences.brands } } }] : []),
            ],
          },
          orderBy: { popularityScore: "desc" },
          take: limit,
          select: attributeSelect,
        })
      : Promise.resolve([]),
    db.product.findMany({ where: base, orderBy: [{ popularityScore: "desc" }, { salesCount: "desc" }], take: Math.ceil(limit / 2), select: attributeSelect }),
    db.product.findMany({ where: base, orderBy: { publishedAt: "desc" }, take: 30, select: attributeSelect }),
  ]);

  const rows = new Map<string, AttributeRow>();
  for (const row of [...affinity, ...popular, ...fresh] as AttributeRow[]) rows.set(row.id, row);
  const all = [...rows.values()];
  const maxPopularity = Math.max(1e-9, ...all.map((row) => row.popularityScore));
  const maxSales = Math.max(1, ...all.map((row) => Math.log1p(row.salesCount)));

  return all.map((row) => ({
    ...toAttributes(row),
    name: row.name,
    brandName: row.brand.name,
    categoryName: row.category.name,
    popularity: Math.log1p(row.salesCount) / maxSales,
    trending: row.popularityScore / maxPopularity,
    ageDays: row.publishedAt ? Math.max(0, (now - row.publishedAt.getTime()) / 86_400_000) : 365,
    sizesInStock: [...new Set(row.variants.filter((variant) => available(variant) > 0).map((variant) => variant.size))],
  }));
}
