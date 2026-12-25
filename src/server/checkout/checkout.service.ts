import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { prisma, transaction, isUniqueViolation, type Db } from "@/server/db/client";
import { ConflictError, ValidationError } from "@/server/errors";
import { getCartRecord, pricingLinesFor, toCartDTO } from "@/server/cart/cart.service";
import { getAddress, snapshotAddress } from "@/server/addresses/address.service";
import { findCoupon, getShippingRule, reserveRedemption } from "@/server/pricing/coupon.service";
import { priceOrder } from "@/server/pricing/pricing";
import * as inventory from "@/server/inventory/inventory.service";
import { releaseUnpaidOrder } from "@/server/orders/order.service";
import { invalidateProducts } from "@/server/cache/invalidation";
import { logger } from "@/server/observability/logger";
import { randomToken } from "@/server/security/crypto";

/**
 * CheckoutService: turns the authoritative server-side cart into a PENDING_PAYMENT order.
 *
 * Nothing about price comes from the client; the request carries only an address id, a
 * shipping method code and an idempotency key. Placement is one transaction:
 *
 *   validate cart → price (pure engine) → create order + immutable snapshots
 *   → reserve stock (conditional updates; all-or-nothing) → claim coupon use → commit
 *
 * Stock is held for RESERVATION_MINUTES; the expiry job releases it if payment never lands.
 */
export const RESERVATION_MINUTES = 15;
const log = logger.child("checkout");

export const placeOrderSchema = z.object({
  addressId: z.uuid("Choose a delivery address."),
  shippingMethod: z.string().min(1).max(40),
  checkoutKey: z.string().regex(/^[A-Za-z0-9_-]{16,80}$/, "Invalid checkout session."),
});

export type PlacedOrder = { orderId: string; orderNumber: string; totalMinor: number; reused: boolean };

function newOrderNumber(now = new Date()): string {
  const date = now.toISOString().slice(2, 10).replaceAll("-", "");
  const suffix = randomToken(6).replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 5).padEnd(5, "X");
  return `LC-${date}-${suffix}`;
}

/** Read-only preview for the review step (same engine, no writes). */
export async function previewCheckout(userId: string, shippingMethod?: string) {
  const cart = await getCartRecord(prisma, { userId, guestToken: null });
  const dto = await toCartDTO(prisma, cart, userId);
  if (!cart || dto.lines.length === 0) return { cart: dto, priced: null };
  const coupon = cart.couponCode ? await findCoupon(prisma, cart.couponCode, userId) : null;
  const shipping = await getShippingRule(prisma, shippingMethod);
  const priced = priceOrder(pricingLinesFor(cart), { coupon: coupon?.rule ?? null, shipping });
  return { cart: dto, priced };
}

async function createOrder(db: Db, userId: string, input: z.infer<typeof placeOrderSchema>, customer: { email: string; name: string }) {
  const cart = await getCartRecord(db, { userId, guestToken: null });
  const dto = await toCartDTO(db, cart, userId);
  if (!cart || dto.lines.length === 0) throw new ValidationError("Your bag is empty.");
  if (dto.hasIssues) {
    throw new ConflictError("Some items in your bag changed since you added them. Review your bag to continue.", {
      lines: dto.lines.filter((line) => line.issue).map((line) => ({ id: line.id, issue: line.issue })),
    });
  }

  const address = await getAddress(userId, input.addressId);
  const couponLookup = cart.couponCode ? await findCoupon(db, cart.couponCode, userId) : null;
  if (couponLookup && !couponLookup.rule) throw new ConflictError(couponLookup.message);
  const shipping = await getShippingRule(db, input.shippingMethod);
  const priced = priceOrder(pricingLinesFor(cart), { coupon: couponLookup?.rule ?? null, shipping });
  const itemsById = new Map(cart.items.map((item) => [item.id, item]));

  const order = await db.order.create({
    data: {
      orderNumber: newOrderNumber(),
      userId,
      status: "PENDING_PAYMENT",
      subtotalMinor: priced.subtotalMinor,
      discountMinor: priced.discountMinor,
      shippingMinor: priced.shippingMinor,
      taxMinor: priced.taxMinor,
      totalMinor: priced.totalMinor,
      couponCode: priced.coupon?.applied ? priced.coupon.code : null,
      shippingMethodCode: shipping.code,
      shippingMethodName: shipping.name,
      shippingAddress: snapshotAddress(address) as Prisma.InputJsonValue,
      customerEmail: customer.email,
      customerName: customer.name,
      checkoutKey: input.checkoutKey,
      reservationExpiresAt: new Date(Date.now() + RESERVATION_MINUTES * 60_000),
      items: {
        create: priced.lines.map((line) => {
          const item = itemsById.get(line.key)!;
          const image = item.variant.imageUrl ?? item.product.images.find((img) => img.colorName === item.variant.colorName)?.url ?? item.product.images[0]?.url ?? null;
          return {
            productId: item.productId,
            variantId: item.variantId,
            productName: item.product.name,
            productSlug: item.product.slug,
            brandName: item.product.brand.name,
            sku: item.variant.sku,
            colorName: item.variant.colorName,
            size: item.variant.size,
            imageUrl: image,
            unitPriceMinor: line.unitPriceMinor,
            quantity: line.quantity,
            lineSubtotalMinor: line.subtotalMinor,
            discountMinor: line.discountMinor,
            taxRateBps: line.taxRateBps,
            taxMinor: line.taxMinor,
            lineTotalMinor: line.totalMinor,
            recommendationRequestId: item.recommendationRequestId,
          };
        }),
      },
      timeline: { create: { fromStatus: null, toStatus: "PENDING_PAYMENT", note: "Order placed, awaiting payment" } },
    },
    select: { id: true, orderNumber: true, totalMinor: true, items: { select: { variantId: true, quantity: true } } },
  });

  await inventory.reserve(db, order.id, order.items);
  if (priced.coupon?.applied && couponLookup?.rule && "id" in couponLookup) {
    await reserveRedemption(db, { couponId: couponLookup.id, userId, orderId: order.id, discountMinor: priced.discountMinor });
  }
  return { order, productIds: [...new Set(cart.items.map((item) => item.productId))] };
}

export async function placeOrder(userId: string, rawInput: unknown, customer: { email: string; name: string }): Promise<PlacedOrder> {
  const parsed = placeOrderSchema.safeParse(rawInput);
  if (!parsed.success) throw ValidationError.fromZod(parsed.error);
  const input = parsed.data;

  // Idempotency: a retried submit (double click, network retry) returns the same order.
  const existing = await prisma.order.findUnique({
    where: { userId_checkoutKey: { userId, checkoutKey: input.checkoutKey } },
    select: { id: true, orderNumber: true, totalMinor: true },
  });
  if (existing) return { orderId: existing.id, orderNumber: existing.orderNumber, totalMinor: existing.totalMinor, reused: true };

  // A new checkout supersedes any order this customer left awaiting payment, so abandoned
  // attempts never hold stock twice.
  const stale = await prisma.order.findMany({ where: { userId, status: "PENDING_PAYMENT" }, select: { id: true, orderNumber: true } });
  for (const order of stale) {
    if (await releaseUnpaidOrder(order.id, "CANCELLED", "Superseded by a new checkout")) continue;
    const { status } = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, select: { status: true } });
    if (status === "PAID") throw new ConflictError(`Your payment for order ${order.orderNumber} went through, so we did not start another.`, { paidOrderNumber: order.orderNumber });
  }

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const { order, productIds } = await transaction((tx) => createOrder(tx, userId, input, customer), { timeoutMs: 20_000 });
      invalidateProducts(productIds.map((id) => ({ id })));
      log.info("order placed", { orderId: order.id, orderNumber: order.orderNumber, totalMinor: order.totalMinor });
      return { orderId: order.id, orderNumber: order.orderNumber, totalMinor: order.totalMinor, reused: false };
    } catch (error) {
      if (isUniqueViolation(error, "checkoutKey")) {
        const raced = await prisma.order.findUniqueOrThrow({ where: { userId_checkoutKey: { userId, checkoutKey: input.checkoutKey } }, select: { id: true, orderNumber: true, totalMinor: true } });
        return { orderId: raced.id, orderNumber: raced.orderNumber, totalMinor: raced.totalMinor, reused: true };
      }
      // Order-number collision (vanishingly rare): the transaction rolled back; retry.
      if (isUniqueViolation(error, "orderNumber") && attempt < 3) continue;
      throw error;
    }
  }
  throw new Error("Unreachable");
}
