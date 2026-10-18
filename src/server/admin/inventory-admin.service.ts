import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/server/db/client";
import { NotFoundError } from "@/server/errors";
import { unsplashUrl } from "@/shared/images";

/**
 * Stock overview for operators. "Available" is stock minus units reserved by unpaid orders;
 * low/out filters compare it with each variant's own threshold, which Prisma's filter API
 * cannot express, hence SQL.
 */
export type InventoryFilter = "all" | "low" | "out";

type Row = {
  id: string;
  sku: string;
  colorName: string;
  colorHex: string;
  size: string;
  stockQuantity: number;
  reservedQuantity: number;
  lowStockThreshold: number;
  isActive: boolean;
  productId: string;
  productName: string;
  productSlug: string;
  productStatus: string;
  image: string | null;
  total: number;
};

export async function listInventory(input: { q?: string; filter: InventoryFilter; page: number }) {
  const take = 30;
  const page = Math.max(1, input.page);
  const term = input.q?.trim();
  const pattern = term ? `%${term.replace(/[\\%_]/g, (match) => `\\${match}`)}%` : null;
  const conditions: Prisma.Sql[] = [Prisma.sql`p.status <> 'ARCHIVED'`];
  if (pattern) conditions.push(Prisma.sql`(p.name ILIKE ${pattern} OR p.slug ILIKE ${pattern} OR v.sku ILIKE ${pattern} OR v."colorName" ILIKE ${pattern})`);
  if (input.filter === "low") conditions.push(Prisma.sql`v."isActive" AND v."stockQuantity" - v."reservedQuantity" <= v."lowStockThreshold"`);
  if (input.filter === "out") conditions.push(Prisma.sql`v."isActive" AND v."stockQuantity" - v."reservedQuantity" <= 0`);
  const order = input.filter === "all" ? Prisma.sql`p.name, v."colorName", v."sizeSort"` : Prisma.sql`v."stockQuantity" - v."reservedQuantity", p.name, v."sizeSort"`;

  const rows = await prisma.$queryRaw<Row[]>`
    SELECT v.id, v.sku, v."colorName", v."colorHex", v.size, v."stockQuantity", v."reservedQuantity", v."lowStockThreshold", v."isActive",
           p.id AS "productId", p.name AS "productName", p.slug AS "productSlug", p.status::text AS "productStatus",
           COALESCE(v."imageUrl", (SELECT url FROM "ProductImage" i WHERE i."productId" = p.id ORDER BY i."sortOrder" LIMIT 1)) AS image,
           COUNT(*) OVER()::int AS total
    FROM "ProductVariant" v JOIN "Product" p ON p.id = v."productId"
    WHERE ${Prisma.join(conditions, " AND ")}
    ORDER BY ${order}
    LIMIT ${take} OFFSET ${(page - 1) * take}`;

  const [summary] = await prisma.$queryRaw<{ units: bigint | null; reserved: bigint | null; low: number; out: number; variants: number }[]>`
    SELECT SUM(v."stockQuantity")::bigint AS units, SUM(v."reservedQuantity")::bigint AS reserved,
           COUNT(*) FILTER (WHERE v."stockQuantity" - v."reservedQuantity" <= v."lowStockThreshold")::int AS low,
           COUNT(*) FILTER (WHERE v."stockQuantity" - v."reservedQuantity" <= 0)::int AS out,
           COUNT(*)::int AS variants
    FROM "ProductVariant" v JOIN "Product" p ON p.id = v."productId"
    WHERE v."isActive" AND p.status <> 'ARCHIVED'`;

  const total = rows[0]?.total ?? 0;
  return {
    rows: rows.map((row) => ({
      id: row.id,
      sku: row.sku,
      colorName: row.colorName,
      colorHex: row.colorHex,
      size: row.size,
      stockQuantity: row.stockQuantity,
      reservedQuantity: row.reservedQuantity,
      lowStockThreshold: row.lowStockThreshold,
      isActive: row.isActive,
      productId: row.productId,
      productName: row.productName,
      productSlug: row.productSlug,
      productStatus: row.productStatus,
      image: row.image ? unsplashUrl(row.image) : null,
      available: row.stockQuantity - row.reservedQuantity,
    })),
    total,
    page,
    pageCount: Math.max(1, Math.ceil(total / take)),
    summary: {
      units: Number(summary?.units ?? 0),
      reserved: Number(summary?.reserved ?? 0),
      low: summary?.low ?? 0,
      out: summary?.out ?? 0,
      variants: summary?.variants ?? 0,
    },
  };
}

export type InventoryRow = Awaited<ReturnType<typeof listInventory>>["rows"][number];

export async function getVariantLedger(variantId: string) {
  const variant = await prisma.productVariant.findUnique({
    where: { id: variantId },
    select: { id: true, sku: true, colorName: true, size: true, stockQuantity: true, reservedQuantity: true, lowStockThreshold: true, product: { select: { id: true, name: true } } },
  });
  if (!variant) throw new NotFoundError("Variant");
  const entries = await prisma.inventoryTransaction.findMany({
    where: { variantId },
    orderBy: { createdAt: "desc" },
    take: 40,
    select: { id: true, type: true, stockDelta: true, reservedDelta: true, stockAfter: true, reservedAfter: true, reason: true, createdAt: true, orderId: true, actorUserId: true },
  });
  const orderIds = [...new Set(entries.flatMap((entry) => (entry.orderId ? [entry.orderId] : [])))];
  const actorIds = [...new Set(entries.flatMap((entry) => (entry.actorUserId ? [entry.actorUserId] : [])))];
  const [orders, actors] = await Promise.all([
    orderIds.length ? prisma.order.findMany({ where: { id: { in: orderIds } }, select: { id: true, orderNumber: true } }) : [],
    actorIds.length ? prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true } }) : [],
  ]);
  const orderNumbers = new Map(orders.map((order) => [order.id, order.orderNumber]));
  const actorNames = new Map(actors.map((actor) => [actor.id, actor.name]));
  return {
    variant: { ...variant, available: variant.stockQuantity - variant.reservedQuantity },
    entries: entries.map((entry) => ({
      ...entry,
      createdAt: entry.createdAt.toISOString(),
      orderNumber: entry.orderId ? (orderNumbers.get(entry.orderId) ?? null) : null,
      actor: entry.actorUserId ? (actorNames.get(entry.actorUserId) ?? null) : null,
    })),
  };
}
