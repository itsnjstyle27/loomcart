import type { Db } from "@/server/db/client";
import { ConflictError, ValidationError } from "@/server/errors";
import type { CouponRule, ShippingRule } from "@/server/pricing/pricing";
import type { ShippingMethodDTO } from "@/shared/types/commerce";

/**
 * Coupons and shipping methods: the database-backed inputs to the pure pricing engine.
 *
 * Coupon usage caps hold under concurrency: the global cap is enforced by a conditional
 * increment (`… WHERE redemptionCount < usageLimit`) plus a CHECK constraint, and each
 * order's redemption is a row keyed by orderId, released if the order expires or is cancelled.
 */
export type CouponLookup = { rule: CouponRule; id: string } | { rule: null; message: string };

export function normalizeCode(code: string): string {
  return code.trim().toUpperCase().replace(/\s+/g, "");
}

export async function findCoupon(db: Db, rawCode: string, userId: string | null, now = new Date()): Promise<CouponLookup> {
  const code = normalizeCode(rawCode);
  if (!/^[A-Z0-9-]{3,40}$/.test(code)) return { rule: null, message: "That code is not valid." };
  const coupon = await db.coupon.findUnique({ where: { code } });
  if (!coupon || !coupon.isActive) return { rule: null, message: "That code is not valid." };
  if ((coupon.startsAt && coupon.startsAt > now) || (coupon.endsAt && coupon.endsAt < now)) {
    return { rule: null, message: "That code has expired." };
  }
  // A use held by the shopper's own unpaid order is still theirs: the next checkout releases that order first.
  const uses = userId ? await db.couponRedemption.findMany({ where: { couponId: coupon.id, userId, status: { in: ["PENDING", "APPLIED"] } }, select: { status: true } }) : [];
  const held = uses.filter((use) => use.status === "PENDING").length;
  if (coupon.usageLimit !== null && coupon.redemptionCount - held >= coupon.usageLimit) {
    return { rule: null, message: "That code has been fully redeemed." };
  }
  if (uses.length - held >= coupon.perUserLimit) return { rule: null, message: "You have already used this code." };
  return {
    id: coupon.id,
    rule: {
      code: coupon.code,
      type: coupon.type,
      value: coupon.value,
      maxDiscountMinor: coupon.maxDiscountMinor,
      minSubtotalMinor: coupon.minSubtotalMinor,
    },
  };
}

/** Inside the order transaction: claim one use of the coupon or fail the whole order. */
export async function reserveRedemption(db: Db, input: { couponId: string; userId: string; orderId: string; discountMinor: number }) {
  const claimed = await db.$executeRaw`
    UPDATE "Coupon" SET "redemptionCount" = "redemptionCount" + 1, "updatedAt" = now()
    WHERE id = ${input.couponId}::uuid AND "isActive" AND ("usageLimit" IS NULL OR "redemptionCount" < "usageLimit")`;
  if (claimed === 0) throw new ConflictError("That code has just been fully redeemed. Remove it to continue.");
  // The UPDATE holds the coupon row, so checkouts racing with the same code are counted one at a time.
  const { perUserLimit } = await db.coupon.findUniqueOrThrow({ where: { id: input.couponId }, select: { perUserLimit: true } });
  const uses = await db.couponRedemption.count({ where: { couponId: input.couponId, userId: input.userId, status: { in: ["PENDING", "APPLIED"] } } });
  if (uses >= perUserLimit) throw new ConflictError("You have already used this code. Remove it to continue.");
  await db.couponRedemption.create({ data: { ...input, status: "PENDING" } });
}

export async function confirmRedemption(db: Db, orderId: string) {
  await db.couponRedemption.updateMany({ where: { orderId, status: "PENDING" }, data: { status: "APPLIED" } });
}

/** Idempotent: only a PENDING/APPLIED redemption is released, exactly once. */
export async function releaseRedemption(db: Db, orderId: string) {
  const redemption = await db.couponRedemption.findUnique({ where: { orderId } });
  if (!redemption || redemption.status === "RELEASED") return;
  const released = await db.couponRedemption.updateMany({ where: { orderId, status: { in: ["PENDING", "APPLIED"] } }, data: { status: "RELEASED" } });
  if (released.count === 1) {
    await db.$executeRaw`UPDATE "Coupon" SET "redemptionCount" = GREATEST("redemptionCount" - 1, 0) WHERE id = ${redemption.couponId}::uuid`;
  }
}

export async function listShippingMethods(db: Db): Promise<ShippingMethodDTO[]> {
  const rows = await db.shippingMethod.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" } });
  return rows.map((row) => ({
    code: row.code,
    name: row.name,
    description: row.description,
    priceMinor: row.priceMinor,
    freeOverMinor: row.freeOverMinor,
    minDays: row.minDays,
    maxDays: row.maxDays,
  }));
}

export async function getShippingRule(db: Db, code?: string | null): Promise<ShippingRule> {
  const method = code
    ? await db.shippingMethod.findFirst({ where: { code, isActive: true } })
    : await db.shippingMethod.findFirst({ where: { isActive: true }, orderBy: { sortOrder: "asc" } });
  if (!method) throw new ValidationError("Choose a delivery option.");
  return { code: method.code, name: method.name, priceMinor: method.priceMinor, freeOverMinor: method.freeOverMinor };
}
