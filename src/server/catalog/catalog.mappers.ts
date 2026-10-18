import type { Prisma } from "@/generated/prisma/client";
import type { ImageRef, ProductCard, ProductDetail, StockLevel, VariantDTO } from "@/shared/types/catalog";
import { unsplashUrl } from "@/shared/images";

/** Prisma selections + pure row → DTO mappers. Kept together so a select and its mapper never drift. */

export const NEW_ARRIVAL_DAYS = 30;
const MAX_LINE_QUANTITY = 10;

export const productCardSelect = {
  id: true,
  slug: true,
  name: true,
  gender: true,
  style: true,
  priceMinor: true,
  compareAtPriceMinor: true,
  currency: true,
  publishedAt: true,
  ratingSum: true,
  ratingCount: true,
  brand: { select: { name: true, slug: true } },
  category: { select: { name: true, slug: true, parent: { select: { slug: true } } } },
  images: { orderBy: { sortOrder: "asc" }, take: 2, select: { url: true, alt: true, colorName: true } },
  variants: {
    where: { isActive: true },
    orderBy: { sizeSort: "asc" },
    select: { colorName: true, colorHex: true, colorFamily: true, size: true, stockQuantity: true, reservedQuantity: true },
  },
} satisfies Prisma.ProductSelect;

export type ProductCardRow = Prisma.ProductGetPayload<{ select: typeof productCardSelect }>;

export const productDetailSelect = {
  ...productCardSelect,
  description: true,
  material: true,
  careInstructions: true,
  fit: true,
  tags: true,
  category: {
    select: { name: true, slug: true, sizeChart: true, parent: { select: { slug: true, name: true } } },
  },
  images: { orderBy: { sortOrder: "asc" }, select: { url: true, alt: true, colorName: true } },
  variants: {
    where: { isActive: true },
    orderBy: [{ colorName: "asc" }, { sizeSort: "asc" }],
    select: {
      id: true,
      sku: true,
      colorName: true,
      colorHex: true,
      colorFamily: true,
      size: true,
      sizeSort: true,
      priceOverrideMinor: true,
      stockQuantity: true,
      reservedQuantity: true,
      lowStockThreshold: true,
      imageUrl: true,
    },
  },
} satisfies Prisma.ProductSelect;

export type ProductDetailRow = Prisma.ProductGetPayload<{ select: typeof productDetailSelect }>;

export function available(variant: { stockQuantity: number; reservedQuantity: number }): number {
  return Math.max(0, variant.stockQuantity - variant.reservedQuantity);
}

export function stockLevelFor(availableQuantity: number, lowThreshold = 5): StockLevel {
  if (availableQuantity <= 0) return "out";
  return availableQuantity <= lowThreshold ? "low" : "in_stock";
}

function image(row: { url: string; alt: string; colorName: string | null } | undefined): ImageRef | null {
  return row ? { url: unsplashUrl(row.url), alt: row.alt, colorName: row.colorName } : null;
}

function isNew(publishedAt: Date | null, now: number): boolean {
  return Boolean(publishedAt && now - publishedAt.getTime() < NEW_ARRIVAL_DAYS * 86_400_000);
}

export function toProductCard(row: ProductCardRow, now = Date.now()): ProductCard {
  const colors = new Map<string, { name: string; hex: string; family: string }>();
  const sizes: string[] = [];
  let inStock = false;
  for (const variant of row.variants) {
    if (!colors.has(variant.colorName)) colors.set(variant.colorName, { name: variant.colorName, hex: variant.colorHex, family: variant.colorFamily });
    if (!sizes.includes(variant.size)) sizes.push(variant.size);
    if (available(variant) > 0) inStock = true;
  }
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    brand: row.brand,
    category: { name: row.category.name, slug: row.category.slug, parentSlug: row.category.parent?.slug ?? null },
    gender: row.gender,
    style: row.style,
    priceMinor: row.priceMinor,
    compareAtPriceMinor: row.compareAtPriceMinor,
    currency: row.currency,
    image: image(row.images[0]),
    hoverImage: image(row.images[1]),
    colors: [...colors.values()],
    sizes,
    inStock,
    isNew: isNew(row.publishedAt, now),
    ratingAverage: row.ratingCount > 0 ? Math.round((row.ratingSum / row.ratingCount) * 10) / 10 : null,
    ratingCount: row.ratingCount,
  };
}

function toVariant(row: ProductDetailRow["variants"][number], basePriceMinor: number): VariantDTO {
  const availableQuantity = available(row);
  const level = stockLevelFor(availableQuantity, row.lowStockThreshold);
  return {
    id: row.id,
    sku: row.sku,
    colorName: row.colorName,
    colorHex: row.colorHex,
    size: row.size,
    priceMinor: row.priceOverrideMinor ?? basePriceMinor,
    stockLevel: level,
    maxQuantity: Math.min(availableQuantity, MAX_LINE_QUANTITY),
    lowStockCount: level === "low" ? availableQuantity : null,
    imageUrl: row.imageUrl ? unsplashUrl(row.imageUrl) : null,
  };
}

export function toProductDetail(row: ProductDetailRow, now = Date.now()): ProductDetail {
  const card = toProductCard({ ...row, images: row.images.slice(0, 2) }, now);
  const parent = row.category.parent;
  return {
    ...card,
    description: row.description,
    material: row.material,
    careInstructions: row.careInstructions,
    fit: row.fit,
    tags: row.tags,
    sizeChart: row.category.sizeChart,
    images: row.images.map((item) => ({ url: unsplashUrl(item.url), alt: item.alt, colorName: item.colorName })),
    variants: row.variants.map((variant) => toVariant(variant, row.priceMinor)),
    categoryPath: [...(parent ? [{ name: parent.name, slug: parent.slug }] : []), { name: row.category.name, slug: row.category.slug }],
    publishedAt: row.publishedAt?.toISOString() ?? null,
  };
}

/**
 * Text indexed by the generated tsvector column. Brand, category path, colours, style and
 * tags live in other tables or arrays, which a generated column cannot reference, so we
 * denormalise them here whenever a product is written.
 */
export function buildSearchDocument(input: {
  brand: string;
  category: string;
  department?: string | null;
  colors: string[];
  style: string;
  fit?: string | null;
  material: string;
  tags: string[];
  gender: string;
}): string {
  const genderWords = input.gender === "WOMEN" ? "women womens" : input.gender === "MEN" ? "men mens" : "unisex";
  return [input.brand, input.category, input.department ?? "", ...input.colors, input.style, input.fit ?? "", input.material, ...input.tags.map((tag) => tag.replaceAll("-", " ")), genderWords]
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}
