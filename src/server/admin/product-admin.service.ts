import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import type { ProductStatus } from "@/generated/prisma/enums";
import { prisma, transaction, isUniqueViolation } from "@/server/db/client";
import { audit } from "@/server/audit/audit.service";
import { invalidateProducts } from "@/server/cache/invalidation";
import { buildSearchDocument } from "@/server/catalog/catalog.mappers";
import { NotFoundError, ValidationError } from "@/server/errors";
import { colorFamilyOf } from "@/shared/color-family";
import { unsplashUrl } from "@/shared/images";

/**
 * Catalogue management. Products are edited as one aggregate (fields + images + variants)
 * in a single transaction, then the denormalised search document is rebuilt and the
 * affected cache tags are invalidated.
 *
 * Variants are never deleted: order lines, cart lines and the inventory ledger reference
 * them. Retiring a size/colour is `isActive = false`, which hides it from the storefront and
 * makes `reserve()` refuse it.
 */

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const minor = z.int().min(0).max(10_000_000_00);

/** Catalogue imagery: the Unsplash CDN (seed data) or our own upload storage. */
export function isAllowedImageReference(value: string): boolean {
  if (/^photo-[\w-]+$/.test(value)) return true;
  if (/^\/uploads\/[\w-]+\.(?:jpe?g|png|webp|avif)$/.test(value)) return true;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "images.unsplash.com";
  } catch {
    return false;
  }
}

const imageInput = z.object({
  url: z.string().trim().max(2048).refine(isAllowedImageReference, "Use an uploaded image or an images.unsplash.com URL."),
  alt: z.string().trim().min(3, "Describe the image for screen readers.").max(300),
  colorName: z.string().trim().max(80).nullable().default(null),
});

const variantInput = z.object({
  id: z.uuid().optional(),
  sku: z
    .string()
    .trim()
    .toUpperCase()
    .max(80)
    .refine((value) => value === "" || /^[A-Z0-9][A-Z0-9-]{2,79}$/.test(value), "Letters, numbers and dashes only.")
    .default(""),
  colorName: z.string().trim().min(1, "Colour is required.").max(80),
  colorHex: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, "Use a hex colour like #1a1a1a."),
  size: z.string().trim().min(1, "Size is required.").max(40),
  priceOverrideMinor: minor.nullable().default(null),
  lowStockThreshold: z.int().min(0).max(1000).default(5),
  isActive: z.boolean().default(true),
  /** Only applied when the variant is created; later changes go through inventory adjustments. */
  initialStock: z.int().min(0).max(100_000).default(0),
});

export const productInputSchema = z
  .object({
    name: z.string().trim().min(3, "Name is too short.").max(180),
    slug: z.string().trim().toLowerCase().max(180).regex(slugPattern, "Lowercase words separated by dashes."),
    description: z.string().trim().min(20, "Write at least a sentence.").max(5000),
    brandId: z.uuid("Choose a brand."),
    categoryId: z.uuid("Choose a category."),
    gender: z.enum(["WOMEN", "MEN", "UNISEX"]),
    status: z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]),
    priceMinor: minor.min(100, "Price must be at least ₹1."),
    compareAtPriceMinor: minor.nullable().default(null),
    material: z.string().trim().min(2).max(180),
    style: z.string().trim().toLowerCase().min(2).max(60).regex(slugPattern, "One lowercase word, e.g. streetwear."),
    fit: z.string().trim().toLowerCase().max(60).nullable().default(null),
    tags: z.array(z.string().trim().toLowerCase().regex(slugPattern).max(40)).max(20).default([]),
    careInstructions: z.string().trim().min(5).max(2000),
    images: z.array(imageInput).min(1, "Add at least one image.").max(12),
    variants: z.array(variantInput).min(1, "Add at least one variant.").max(150),
  })
  .superRefine((value, context) => {
    if (value.compareAtPriceMinor !== null && value.compareAtPriceMinor <= value.priceMinor) {
      context.addIssue({ code: "custom", path: ["compareAtPriceMinor"], message: "Compare-at price must be higher than the price." });
    }
    const seen = new Set<string>();
    value.variants.forEach((variant, index) => {
      const key = `${variant.colorName.toLowerCase()}|${variant.size.toLowerCase()}`;
      if (seen.has(key)) context.addIssue({ code: "custom", path: ["variants", index, "size"], message: "Duplicate colour and size." });
      seen.add(key);
    });
    const skus = value.variants.map((variant) => variant.sku).filter(Boolean);
    if (new Set(skus).size !== skus.length) context.addIssue({ code: "custom", path: ["variants"], message: "SKUs must be unique." });
    if (value.status === "ACTIVE" && !value.variants.some((variant) => variant.isActive)) {
      context.addIssue({ code: "custom", path: ["status"], message: "An active product needs at least one active variant." });
    }
  });

export type ProductInput = z.input<typeof productInputSchema>;

// ─── Reads ─────────────────────────────────────────────────────────────────────────────────

export async function listProductsAdmin(input: { q?: string; status?: ProductStatus; page?: number }) {
  const take = 20;
  const page = Math.max(1, input.page ?? 1);
  const where: Prisma.ProductWhereInput = {
    ...(input.status ? { status: input.status } : {}),
    ...(input.q
      ? {
          OR: [
            { name: { contains: input.q, mode: "insensitive" } },
            { slug: { contains: input.q.toLowerCase() } },
            { brand: { name: { contains: input.q, mode: "insensitive" } } },
            { variants: { some: { sku: { contains: input.q.toUpperCase() } } } },
          ],
        }
      : {}),
  };
  const [rows, total, counts] = await Promise.all([
    prisma.product.findMany({
      where,
      orderBy: [{ updatedAt: "desc" }],
      skip: (page - 1) * take,
      take,
      select: {
        id: true,
        name: true,
        slug: true,
        status: true,
        priceMinor: true,
        compareAtPriceMinor: true,
        salesCount: true,
        updatedAt: true,
        brand: { select: { name: true } },
        category: { select: { name: true } },
        images: { orderBy: { sortOrder: "asc" }, take: 1, select: { url: true } },
        variants: { where: { isActive: true }, select: { stockQuantity: true, reservedQuantity: true, lowStockThreshold: true } },
      },
    }),
    prisma.product.count({ where }),
    prisma.product.groupBy({ by: ["status"], _count: { _all: true } }),
  ]);
  return {
    products: rows.map((row) => {
      const available = row.variants.reduce((sum, variant) => sum + Math.max(0, variant.stockQuantity - variant.reservedQuantity), 0);
      return {
        id: row.id,
        name: row.name,
        slug: row.slug,
        status: row.status,
        priceMinor: row.priceMinor,
        compareAtPriceMinor: row.compareAtPriceMinor,
        salesCount: row.salesCount,
        updatedAt: row.updatedAt.toISOString(),
        brand: row.brand.name,
        category: row.category.name,
        image: row.images[0] ? unsplashUrl(row.images[0].url) : null,
        variantCount: row.variants.length,
        available,
        lowVariants: row.variants.filter((variant) => variant.stockQuantity - variant.reservedQuantity <= variant.lowStockThreshold).length,
      };
    }),
    total,
    page,
    pageCount: Math.max(1, Math.ceil(total / take)),
    statusCounts: Object.fromEntries(counts.map((row) => [row.status, row._count._all])) as Partial<Record<ProductStatus, number>>,
  };
}

export async function getProductFormOptions() {
  const [brands, categories, styles, fits] = await Promise.all([
    prisma.brand.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.category.findMany({ where: { parentId: { not: null } }, orderBy: [{ parent: { sortOrder: "asc" } }, { sortOrder: "asc" }], select: { id: true, name: true, parent: { select: { name: true } } } }),
    prisma.product.findMany({ distinct: ["style"], select: { style: true }, orderBy: { style: "asc" } }),
    prisma.product.findMany({ distinct: ["fit"], where: { fit: { not: null } }, select: { fit: true }, orderBy: { fit: "asc" } }),
  ]);
  return {
    brands,
    categories: categories.map((category) => ({ id: category.id, name: category.name, group: category.parent?.name ?? "Other" })),
    styles: styles.map((row) => row.style),
    fits: fits.flatMap((row) => (row.fit ? [row.fit] : [])),
  };
}

export type ProductFormOptions = Awaited<ReturnType<typeof getProductFormOptions>>;

export async function getProductForEdit(id: string) {
  const product = await prisma.product.findUnique({
    where: { id },
    include: {
      images: { orderBy: { sortOrder: "asc" } },
      variants: { orderBy: [{ colorName: "asc" }, { sizeSort: "asc" }] },
    },
  });
  if (!product) throw new NotFoundError("Product");
  return {
    id: product.id,
    status: product.status,
    publishedAt: product.publishedAt?.toISOString() ?? null,
    updatedAt: product.updatedAt.toISOString(),
    stats: { salesCount: product.salesCount, ratingCount: product.ratingCount, rating: product.ratingCount ? product.ratingSum / product.ratingCount : null, popularity: product.popularityScore },
    input: {
      name: product.name,
      slug: product.slug,
      description: product.description,
      brandId: product.brandId,
      categoryId: product.categoryId,
      gender: product.gender,
      status: product.status,
      priceMinor: product.priceMinor,
      compareAtPriceMinor: product.compareAtPriceMinor,
      material: product.material,
      style: product.style,
      fit: product.fit,
      tags: product.tags,
      careInstructions: product.careInstructions,
      images: product.images.map((image) => ({ url: image.url, alt: image.alt, colorName: image.colorName })),
      variants: product.variants.map((variant) => ({
        id: variant.id,
        sku: variant.sku,
        colorName: variant.colorName,
        colorHex: variant.colorHex,
        size: variant.size,
        priceOverrideMinor: variant.priceOverrideMinor,
        lowStockThreshold: variant.lowStockThreshold,
        isActive: variant.isActive,
        initialStock: 0,
      })),
    } satisfies ProductInput,
    stock: Object.fromEntries(product.variants.map((variant) => [variant.id, { stock: variant.stockQuantity, reserved: variant.reservedQuantity }])) as Record<string, { stock: number; reserved: number }>,
  };
}

export type ProductForEdit = Awaited<ReturnType<typeof getProductForEdit>>;

// ─── Writes ────────────────────────────────────────────────────────────────────────────────

function code(text: string, length: number) {
  return text
    .replace(/[^A-Za-z0-9 ]/g, "")
    .split(/\s+/)
    .map((word) => word[0] ?? "")
    .join("")
    .toUpperCase()
    .padEnd(length, "X")
    .slice(0, length);
}

/** Size order for the selector: known scales first, anything else after in input order. */
const sizeScale = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "28", "30", "32", "34", "36", "38", "UK 5", "UK 6", "UK 7", "UK 8", "UK 9", "UK 10", "UK 11", "ONE SIZE"];
function sizeSortFor(size: string, fallback: number) {
  const index = sizeScale.indexOf(size.toUpperCase());
  return index >= 0 ? index + 1 : 100 + fallback;
}

const trackedFields = ["name", "slug", "status", "priceMinor", "compareAtPriceMinor", "brandId", "categoryId", "gender", "style", "fit", "material"] as const;

/**
 * Create (no `productId`) or update a product aggregate. Returns the product id.
 * Concurrency: the product row is locked for the duration, so two admins saving the same
 * product serialise; variant SKUs and the product slug are protected by unique indexes.
 */
export async function saveProduct(rawInput: unknown, actor: { userId: string; requestId?: string }, productId?: string): Promise<{ id: string; slug: string }> {
  const parsed = productInputSchema.safeParse(rawInput);
  if (!parsed.success) throw ValidationError.fromZod(parsed.error);
  const input = parsed.data;

  const [brand, category] = await Promise.all([
    prisma.brand.findUnique({ where: { id: input.brandId }, select: { name: true, slug: true } }),
    prisma.category.findUnique({ where: { id: input.categoryId }, select: { name: true, parentId: true, parent: { select: { name: true } } } }),
  ]);
  if (!brand) throw new ValidationError("Choose a brand.", { brandId: ["Unknown brand."] });
  if (!category?.parentId) throw new ValidationError("Choose a category.", { categoryId: ["Choose a specific category, not a department."] });

  const clash = await prisma.product.findFirst({ where: { slug: input.slug, ...(productId ? { id: { not: productId } } : {}) }, select: { id: true } });
  if (clash) throw new ValidationError("That URL slug is already used.", { slug: ["Already used by another product."] });

  const activeColors = [...new Set(input.variants.filter((variant) => variant.isActive).map((variant) => variant.colorName))];
  const searchDocument = buildSearchDocument({
    brand: brand.name,
    category: category.name,
    department: category.parent?.name ?? null,
    colors: activeColors,
    style: input.style,
    fit: input.fit,
    material: input.material,
    tags: input.tags,
    gender: input.gender,
  });
  const imageForColor = (colorName: string) => input.images.find((image) => image.colorName?.toLowerCase() === colorName.toLowerCase())?.url ?? null;

  try {
    const result = await transaction(async (tx) => {
      let previous: Awaited<ReturnType<typeof tx.product.findUnique>> = null;
      if (productId) {
        await tx.$queryRaw`SELECT id FROM "Product" WHERE id = ${productId}::uuid FOR UPDATE`;
        previous = await tx.product.findUnique({ where: { id: productId } });
        if (!previous) throw new NotFoundError("Product");
      }
      const data = {
        name: input.name,
        slug: input.slug,
        description: input.description,
        brandId: input.brandId,
        categoryId: input.categoryId,
        gender: input.gender,
        status: input.status,
        priceMinor: input.priceMinor,
        compareAtPriceMinor: input.compareAtPriceMinor,
        material: input.material,
        style: input.style,
        fit: input.fit || null,
        tags: [...new Set(input.tags)],
        careInstructions: input.careInstructions,
        searchDocument,
        publishedAt: input.status === "ACTIVE" ? (previous?.publishedAt ?? new Date()) : (previous?.publishedAt ?? null),
      };
      const product = previous ? await tx.product.update({ where: { id: previous.id }, data }) : await tx.product.create({ data });

      await tx.productImage.deleteMany({ where: { productId: product.id } });
      await tx.productImage.createMany({ data: input.images.map((image, index) => ({ productId: product.id, url: image.url, alt: image.alt, colorName: image.colorName || null, sortOrder: index })) });

      const existing = await tx.productVariant.findMany({ where: { productId: product.id }, select: { id: true, sku: true, colorName: true, size: true } });
      const byId = new Map(existing.map((variant) => [variant.id, variant]));
      const byKey = new Map(existing.map((variant) => [`${variant.colorName.toLowerCase()}|${variant.size.toLowerCase()}`, variant]));
      const touched = new Set<string>();
      let created = 0;

      for (const [index, variant] of input.variants.entries()) {
        const match = (variant.id ? byId.get(variant.id) : undefined) ?? byKey.get(`${variant.colorName.toLowerCase()}|${variant.size.toLowerCase()}`);
        if (variant.id && !match) throw new ValidationError("A variant no longer belongs to this product. Reload and try again.");
        const fields = {
          colorName: variant.colorName,
          colorHex: variant.colorHex.toLowerCase(),
          colorFamily: colorFamilyOf(variant.colorName, variant.colorHex),
          size: variant.size,
          sizeSort: sizeSortFor(variant.size, index),
          priceOverrideMinor: variant.priceOverrideMinor,
          lowStockThreshold: variant.lowStockThreshold,
          isActive: variant.isActive,
          imageUrl: imageForColor(variant.colorName),
        };
        if (match) {
          touched.add(match.id);
          await tx.productVariant.update({ where: { id: match.id }, data: { ...fields, ...(variant.sku && variant.sku !== match.sku ? { sku: variant.sku } : {}) } });
          continue;
        }
        const sku = variant.sku || `${code(brand.name, 2)}-${code(input.name, 3)}-${code(variant.colorName, 3)}-${variant.size.replace(/\s+/g, "").toUpperCase()}`;
        const row = await tx.productVariant.create({ data: { ...fields, productId: product.id, sku, stockQuantity: variant.initialStock } });
        touched.add(row.id);
        created += 1;
        if (variant.initialStock > 0) {
          await tx.inventoryTransaction.create({
            data: {
              variantId: row.id,
              type: "RESTOCK",
              stockDelta: variant.initialStock,
              reservedDelta: 0,
              stockAfter: variant.initialStock,
              reservedAfter: 0,
              actorUserId: actor.userId,
              reason: "Opening stock",
              idempotencyKey: `variant-initial:${row.id}`,
            },
          });
        }
      }
      // Variants omitted from the payload are retired, never deleted.
      const retired = existing.filter((variant) => !touched.has(variant.id)).map((variant) => variant.id);
      if (retired.length) await tx.productVariant.updateMany({ where: { id: { in: retired } }, data: { isActive: false } });

      const changes: Record<string, unknown> = previous
        ? Object.fromEntries(trackedFields.filter((field) => previous[field] !== product[field]).map((field) => [field, { from: previous[field], to: product[field] }]))
        : { created: { name: product.name, slug: product.slug, status: product.status } };
      await audit(tx, {
        actorUserId: actor.userId,
        action: previous ? "product.update" : "product.create",
        entityType: "Product",
        entityId: product.id,
        requestId: actor.requestId,
        changes: { ...changes, variantsCreated: created, variantsRetired: retired.length, images: input.images.length },
      });
      return { id: product.id, slug: product.slug, previousSlug: previous?.slug };
    });
    invalidateProducts([{ id: result.id, slug: result.slug }, ...(result.previousSlug && result.previousSlug !== result.slug ? [{ id: result.id, slug: result.previousSlug }] : [])]);
    return { id: result.id, slug: result.slug };
  } catch (error) {
    if (isUniqueViolation(error, "sku")) throw new ValidationError("A SKU is already used by another product.", { variants: ["A SKU is already in use."] });
    if (isUniqueViolation(error, "slug")) throw new ValidationError("That URL slug is already used.", { slug: ["Already used by another product."] });
    throw error;
  }
}

export async function setProductStatus(productId: string, status: ProductStatus, actor: { userId: string; requestId?: string }) {
  const product = await transaction(async (tx) => {
    const current = await tx.product.findUnique({ where: { id: productId }, select: { status: true, slug: true, publishedAt: true, variants: { where: { isActive: true }, select: { id: true }, take: 1 } } });
    if (!current) throw new NotFoundError("Product");
    if (current.status === status) return { id: productId, slug: current.slug };
    if (status === "ACTIVE" && current.variants.length === 0) throw new ValidationError("Add an active variant before publishing.");
    await tx.product.update({ where: { id: productId }, data: { status, ...(status === "ACTIVE" && !current.publishedAt ? { publishedAt: new Date() } : {}) } });
    await audit(tx, { actorUserId: actor.userId, action: "product.status", entityType: "Product", entityId: productId, requestId: actor.requestId, changes: { from: current.status, to: status } });
    return { id: productId, slug: current.slug };
  });
  invalidateProducts([product]);
}
