import type { InventoryTransactionType } from "@/generated/prisma/enums";
import { prisma, transaction, type Db } from "@/server/db/client";
import { audit } from "@/server/audit/audit.service";
import { InventoryError, NotFoundError, ValidationError, type UnavailableLine } from "@/server/errors";

/**
 * InventoryService. Stock lives on ProductVariant (stockQuantity, reservedQuantity) with an
 * append-only InventoryTransaction ledger.
 *
 * Concurrency model: every change is ONE conditional UPDATE, e.g.
 *
 *   UPDATE "ProductVariant" SET "reservedQuantity" = "reservedQuantity" + $q
 *   WHERE id = $id AND "stockQuantity" - "reservedQuantity" >= $q
 *
 * Postgres takes the row lock and re-evaluates the WHERE after any concurrent writer commits,
 * so two checkouts racing for the last unit cannot both succeed: one updates a row, the other
 * updates zero rows and fails cleanly. Lines are processed in variantId order so concurrent
 * multi-line orders acquire locks in the same order (no deadlocks). CHECK constraints are the
 * final backstop: stock and reservations can never go negative or cross.
 *
 * Lifecycle: RESERVATION at order placement → SALE on payment (reserved → sold) or RELEASE on
 * expiry/cancellation → RETURN on refund/cancel after payment.
 */
export type StockLine = { variantId: string; quantity: number };
type Row = { stockQuantity: number; reservedQuantity: number };

function sorted(lines: StockLine[]): StockLine[] {
  const merged = new Map<string, number>();
  for (const line of lines) merged.set(line.variantId, (merged.get(line.variantId) ?? 0) + line.quantity);
  return [...merged.entries()].map(([variantId, quantity]) => ({ variantId, quantity })).sort((a, b) => a.variantId.localeCompare(b.variantId));
}

async function ledger(
  db: Db,
  input: { variantId: string; type: InventoryTransactionType; stockDelta: number; reservedDelta: number; after: Row; orderId?: string; actorUserId?: string; reason?: string; key: string },
) {
  await db.inventoryTransaction.create({
    data: {
      variantId: input.variantId,
      type: input.type,
      stockDelta: input.stockDelta,
      reservedDelta: input.reservedDelta,
      stockAfter: input.after.stockQuantity,
      reservedAfter: input.after.reservedQuantity,
      orderId: input.orderId ?? null,
      actorUserId: input.actorUserId ?? null,
      reason: input.reason ?? null,
      idempotencyKey: input.key,
    },
  });
}

async function availableNow(db: Db, variantId: string): Promise<number> {
  const row = await db.productVariant.findUnique({ where: { id: variantId }, select: { stockQuantity: true, reservedQuantity: true, isActive: true } });
  return row && row.isActive ? Math.max(0, row.stockQuantity - row.reservedQuantity) : 0;
}

/** Reserve stock for a new order. All-or-nothing: throws InventoryError listing every short line. */
export async function reserve(db: Db, orderId: string, lines: StockLine[]): Promise<void> {
  const shortages: UnavailableLine[] = [];
  for (const line of sorted(lines)) {
    const rows = await db.$queryRaw<Row[]>`
      UPDATE "ProductVariant"
      SET "reservedQuantity" = "reservedQuantity" + ${line.quantity}, "updatedAt" = now()
      WHERE id = ${line.variantId}::uuid AND "isActive" AND "stockQuantity" - "reservedQuantity" >= ${line.quantity}
      RETURNING "stockQuantity", "reservedQuantity"`;
    const after = rows[0];
    if (!after) {
      shortages.push({ variantId: line.variantId, requested: line.quantity, available: await availableNow(db, line.variantId) });
      continue;
    }
    await ledger(db, { variantId: line.variantId, type: "RESERVATION", stockDelta: 0, reservedDelta: line.quantity, after, orderId, key: `reserve:${orderId}:${line.variantId}` });
  }
  if (shortages.length > 0) throw new InventoryError(shortages);
}

/** Payment captured: reserved units become sold units. */
export async function commitSale(db: Db, orderId: string, lines: StockLine[]): Promise<void> {
  for (const line of sorted(lines)) {
    const rows = await db.$queryRaw<Row[]>`
      UPDATE "ProductVariant"
      SET "stockQuantity" = "stockQuantity" - ${line.quantity}, "reservedQuantity" = "reservedQuantity" - ${line.quantity}, "updatedAt" = now()
      WHERE id = ${line.variantId}::uuid AND "reservedQuantity" >= ${line.quantity} AND "stockQuantity" >= ${line.quantity}
      RETURNING "stockQuantity", "reservedQuantity"`;
    const after = rows[0];
    if (!after) throw new Error(`Reservation missing for variant ${line.variantId} on order ${orderId}`);
    await ledger(db, { variantId: line.variantId, type: "SALE", stockDelta: -line.quantity, reservedDelta: -line.quantity, after, orderId, key: `sale:${orderId}:${line.variantId}` });
  }
}

/**
 * Payment captured after the reservation expired (slow UPI approval, delayed webhook): try to
 * sell from free stock. Returns false if any line is no longer available; the caller then
 * refunds instead of overselling.
 */
export async function lateSale(db: Db, orderId: string, lines: StockLine[]): Promise<boolean> {
  for (const line of sorted(lines)) {
    const rows = await db.$queryRaw<Row[]>`
      UPDATE "ProductVariant"
      SET "stockQuantity" = "stockQuantity" - ${line.quantity}, "updatedAt" = now()
      WHERE id = ${line.variantId}::uuid AND "stockQuantity" - "reservedQuantity" >= ${line.quantity}
      RETURNING "stockQuantity", "reservedQuantity"`;
    const after = rows[0];
    if (!after) return false;
    await ledger(db, { variantId: line.variantId, type: "SALE", stockDelta: -line.quantity, reservedDelta: 0, after, orderId, reason: "Late capture after reservation expiry", key: `sale:${orderId}:${line.variantId}` });
  }
  return true;
}

/** Order expired or was cancelled before payment: give the reserved units back. */
export async function release(db: Db, orderId: string, lines: StockLine[], reason: string): Promise<void> {
  for (const line of sorted(lines)) {
    const rows = await db.$queryRaw<Row[]>`
      UPDATE "ProductVariant"
      SET "reservedQuantity" = "reservedQuantity" - ${line.quantity}, "updatedAt" = now()
      WHERE id = ${line.variantId}::uuid AND "reservedQuantity" >= ${line.quantity}
      RETURNING "stockQuantity", "reservedQuantity"`;
    const after = rows[0];
    if (!after) continue;
    await ledger(db, { variantId: line.variantId, type: "RELEASE", stockDelta: 0, reservedDelta: -line.quantity, after, orderId, reason, key: `release:${orderId}:${line.variantId}` });
  }
}

/** Paid order cancelled or refunded before dispatch: units go back on the shelf. */
export async function restock(db: Db, orderId: string, lines: StockLine[], reason: string, actorUserId?: string): Promise<void> {
  for (const line of sorted(lines)) {
    const rows = await db.$queryRaw<Row[]>`
      UPDATE "ProductVariant" SET "stockQuantity" = "stockQuantity" + ${line.quantity}, "updatedAt" = now()
      WHERE id = ${line.variantId}::uuid
      RETURNING "stockQuantity", "reservedQuantity"`;
    const after = rows[0];
    if (!after) continue;
    await ledger(db, { variantId: line.variantId, type: "RETURN", stockDelta: line.quantity, reservedDelta: 0, after, orderId, actorUserId, reason, key: `return:${orderId}:${line.variantId}` });
  }
}

/**
 * Admin stock change. RESTOCK adds units; ADJUSTMENT applies a signed correction (stock
 * count, damage). Refuses to drop stock below what is already reserved for open orders.
 */
export async function adjustStock(input: {
  variantId: string;
  type: "RESTOCK" | "ADJUSTMENT";
  delta: number;
  reason: string;
  actorUserId: string;
  requestId?: string;
  idempotencyKey: string;
}): Promise<{ stockQuantity: number; reservedQuantity: number; productId: string }> {
  if (!Number.isInteger(input.delta) || input.delta === 0 || Math.abs(input.delta) > 100_000) throw new ValidationError("Enter a non-zero whole number.");
  if (input.type === "RESTOCK" && input.delta < 0) throw new ValidationError("A restock must add units.");
  return transaction(async (tx) => {
    const variant = await tx.productVariant.findUnique({ where: { id: input.variantId }, select: { productId: true } });
    if (!variant) throw new NotFoundError("Variant");
    const already = await tx.inventoryTransaction.findUnique({ where: { idempotencyKey: input.idempotencyKey }, select: { stockAfter: true, reservedAfter: true } });
    if (already) return { stockQuantity: already.stockAfter, reservedQuantity: already.reservedAfter, productId: variant.productId };
    const rows = await tx.$queryRaw<Row[]>`
      UPDATE "ProductVariant" SET "stockQuantity" = "stockQuantity" + ${input.delta}, "updatedAt" = now()
      WHERE id = ${input.variantId}::uuid AND "stockQuantity" + ${input.delta} >= "reservedQuantity"
      RETURNING "stockQuantity", "reservedQuantity"`;
    const after = rows[0];
    if (!after) throw new ValidationError("Stock cannot go below the units already reserved for open orders.");
    await ledger(tx, {
      variantId: input.variantId,
      type: input.type,
      stockDelta: input.delta,
      reservedDelta: 0,
      after,
      actorUserId: input.actorUserId,
      reason: input.reason,
      key: input.idempotencyKey,
    });
    await audit(tx, {
      actorUserId: input.actorUserId,
      action: "inventory.adjust",
      entityType: "ProductVariant",
      entityId: input.variantId,
      requestId: input.requestId,
      changes: { type: input.type, delta: input.delta, reason: input.reason, stockAfter: after.stockQuantity },
    });
    return { ...after, productId: variant.productId };
  });
}

export async function lowStockVariants(limit = 20) {
  return prisma.$queryRaw<
    { id: string; sku: string; size: string; colorName: string; stockQuantity: number; reservedQuantity: number; lowStockThreshold: number; productId: string; productName: string; productSlug: string }[]
  >`
    SELECT v.id, v.sku, v.size, v."colorName", v."stockQuantity", v."reservedQuantity", v."lowStockThreshold",
           p.id AS "productId", p.name AS "productName", p.slug AS "productSlug"
    FROM "ProductVariant" v JOIN "Product" p ON p.id = v."productId"
    WHERE v."isActive" AND p.status = 'ACTIVE' AND v."stockQuantity" - v."reservedQuantity" <= v."lowStockThreshold"
    ORDER BY v."stockQuantity" - v."reservedQuantity" ASC, p.name
    LIMIT ${limit}`;
}
