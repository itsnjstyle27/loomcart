import { after } from "next/server";
import { z } from "zod";
import type { OrderStatus, PaymentProvider } from "@/generated/prisma/enums";
import type { Prisma } from "@/generated/prisma/client";
import { prisma, transaction, advisoryLock, type Db } from "@/server/db/client";
import { ConflictError, NotFoundError, PaymentError, ValidationError } from "@/server/errors";
import { getGateway, type GatewayPayment } from "@/server/payments/gateway";
import type { MockGateway } from "@/server/payments/mock.gateway";
import * as inventory from "@/server/inventory/inventory.service";
import { confirmRedemption } from "@/server/pricing/coupon.service";
import { lockOrder, recordTransition } from "@/server/orders/order.service";
import { assertTransition } from "@/server/orders/order-state";
import { attributePurchase } from "@/server/personalization/recommendation-tracking.service";
import { invalidateRecommendations } from "@/server/personalization/recommendation-cache";
import { recordEvent } from "@/server/events/event.service";
import { queueEmail } from "@/server/notifications/notification.service";
import { enqueueJob, kickJobs, windowKey, type JobPayload } from "@/server/jobs/queue";
import { audit } from "@/server/audit/audit.service";
import { appUrl } from "@/server/config/env";
import { invalidateProducts } from "@/server/cache/invalidation";
import { logger } from "@/server/observability/logger";

/**
 * PaymentService.
 *
 *   createPaymentSession → (customer pays in Razorpay Checkout) → verifyClientPayment
 *                                                                        │
 *   webhook payment.captured ──────────────────────────────────────▶ finalizeCapturedPayment
 *   reconciliation job (gateway lookup) ───────────────────────────▶      (idempotent)
 *
 * The browser's "success" is never trusted on its own: the handler's signature is verified
 * against the order id WE stored, then the payment is fetched from the gateway and its
 * order, amount and currency must match before anything is fulfilled. The webhook is the
 * second, independent path; whichever arrives first wins a conditional status claim and the
 * other becomes a no-op, so a payment can never be fulfilled (or stock deducted) twice.
 */
const log = logger.child("payments");
const SESSION_REUSE_MINUTES = 20;
/** Idempotency-key prefix of refunds that return a second charge for an order already paid. */
const DUPLICATE_REFUND = "auto-duplicate:";

async function paymentEvent(db: Db, paymentId: string, type: string, source: string, detail?: Record<string, unknown>) {
  await db.paymentEvent.create({ data: { paymentId, type, source, detail: detail as Prisma.InputJsonValue | undefined } });
}

// ─── Session ───────────────────────────────────────────────────────────────────────────────

export type PaymentSession = {
  orderId: string;
  orderNumber: string;
  provider: "razorpay" | "mock";
  keyId: string;
  providerOrderId: string;
  amountMinor: number;
  currency: string;
  customer: { name: string; email: string };
  expiresAt: string | null;
};

export async function createPaymentSession(userId: string, orderId: string): Promise<PaymentSession> {
  const order = await prisma.order.findFirst({
    where: { id: orderId, userId },
    select: { id: true, orderNumber: true, status: true, totalMinor: true, currency: true, reservationExpiresAt: true, customerName: true, customerEmail: true },
  });
  if (!order) throw new NotFoundError("Order");
  if (order.status === "PAID") throw new ConflictError("This order is already paid.", { paidOrderNumber: order.orderNumber });
  if (order.status !== "PENDING_PAYMENT") throw new ConflictError("This order can no longer be paid.");
  if (!order.reservationExpiresAt || order.reservationExpiresAt <= new Date()) {
    throw new ConflictError("The payment window for this order has closed. Your items are back in your bag.");
  }

  const gateway = await getGateway();
  const payment = await transaction(async (tx) => {
    // One live payment session per order: concurrent "Pay" clicks share it.
    await advisoryLock(tx, `payment-session:${orderId}`);
    const reusable = await tx.payment.findFirst({
      where: {
        orderId,
        provider: gateway.provider,
        status: { in: ["CREATED", "FAILED"] },
        amountMinor: order.totalMinor,
        createdAt: { gt: new Date(Date.now() - SESSION_REUSE_MINUTES * 60_000) },
      },
      orderBy: { createdAt: "desc" },
    });
    if (reusable) return reusable;
    const { providerOrderId } = await gateway.createOrder({
      amountMinor: order.totalMinor,
      currency: order.currency,
      receipt: order.orderNumber,
      notes: { orderId: order.id, orderNumber: order.orderNumber },
    });
    const created = await tx.payment.create({
      data: { orderId, provider: gateway.provider, amountMinor: order.totalMinor, currency: order.currency, providerOrderId },
    });
    await paymentEvent(tx, created.id, "SESSION_CREATED", "SYSTEM", { providerOrderId });
    return created;
  }, { timeoutMs: 20_000 });

  return {
    orderId: order.id,
    orderNumber: order.orderNumber,
    provider: gateway.provider === "RAZORPAY" ? "razorpay" : "mock",
    keyId: gateway.publicKey,
    providerOrderId: payment.providerOrderId,
    amountMinor: payment.amountMinor,
    currency: payment.currency,
    customer: { name: order.customerName, email: order.customerEmail },
    expiresAt: order.reservationExpiresAt.toISOString(),
  };
}

// ─── Client verification ───────────────────────────────────────────────────────────────────

export const verifyPaymentSchema = z.object({
  orderId: z.uuid(),
  providerOrderId: z.string().min(6).max(100),
  providerPaymentId: z.string().min(6).max(100),
  signature: z.string().min(16).max(256),
});

function assertGatewayMatches(payment: { providerOrderId: string; amountMinor: number; currency: string }, gateway: GatewayPayment) {
  if (gateway.orderId !== payment.providerOrderId) return "ORDER_MISMATCH";
  if (gateway.amountMinor !== payment.amountMinor || gateway.currency !== payment.currency) return "AMOUNT_MISMATCH";
  return null;
}

export async function verifyClientPayment(userId: string, rawInput: unknown): Promise<{ orderNumber: string; status: OrderStatus }> {
  const parsed = verifyPaymentSchema.safeParse(rawInput);
  if (!parsed.success) throw ValidationError.fromZod(parsed.error);
  const input = parsed.data;

  const payment = await prisma.payment.findUnique({
    where: { providerOrderId: input.providerOrderId },
    include: { order: { select: { id: true, userId: true, orderNumber: true } } },
  });
  // Ownership: the payment must belong to this user's order.
  if (!payment || payment.order.userId !== userId || payment.orderId !== input.orderId) throw new NotFoundError("Payment");

  const gateway = await getGateway(payment.provider);
  if (!gateway.verifyCheckoutSignature(payment.providerOrderId, input.providerPaymentId, input.signature)) {
    await paymentEvent(prisma, payment.id, "SIGNATURE_INVALID", "CLIENT_VERIFY", { providerPaymentId: input.providerPaymentId });
    log.warn("payment signature rejected", { paymentId: payment.id });
    throw new PaymentError("We could not verify this payment. If you were charged, it will be reconciled automatically.");
  }

  let gatewayPayment = await gateway.fetchPayment(input.providerPaymentId);
  const mismatch = assertGatewayMatches(payment, gatewayPayment);
  if (mismatch) {
    await paymentEvent(prisma, payment.id, mismatch, "CLIENT_VERIFY", { gatewayOrderId: gatewayPayment.orderId, gatewayAmount: gatewayPayment.amountMinor });
    log.error("payment does not match order", { paymentId: payment.id, mismatch });
    throw new PaymentError("This payment does not match your order. Our team has been alerted.");
  }
  if (gatewayPayment.status === "authorized") {
    gatewayPayment = await gateway.capturePayment(gatewayPayment.id, payment.amountMinor, payment.currency);
  }
  if (gatewayPayment.status === "failed") {
    await markPaymentFailed(payment.id, gatewayPayment, "CLIENT_VERIFY");
    throw new PaymentError(gatewayPayment.errorDescription ?? "The payment did not go through.");
  }
  if (gatewayPayment.status === "captured") {
    await finalizeCapturedPayment(payment.id, gatewayPayment, "CLIENT_VERIFY");
  }
  const order = await prisma.order.findUniqueOrThrow({ where: { id: payment.orderId }, select: { orderNumber: true, status: true } });
  return order;
}

// ─── Finalisation ──────────────────────────────────────────────────────────────────────────

export type FinalizeOutcome = "FINALIZED" | "LATE_SALE" | "ALREADY_FINALIZED" | "REFUND_REQUIRED" | "DUPLICATE_PAYMENT";

async function markOrderPaid(
  tx: Prisma.TransactionClient,
  order: { id: string; status: OrderStatus; userId: string },
  note: string,
) {
  assertTransition(order.status, "PAID");
  const updated = await tx.order.update({
    where: { id: order.id },
    data: { status: "PAID", paidAt: new Date(), reservationExpiresAt: null, cancelledAt: null, cancellationReason: null },
    select: {
      orderNumber: true,
      customerEmail: true,
      customerName: true,
      totalMinor: true,
      couponCode: true,
      items: { select: { productId: true, variantId: true, productName: true, colorName: true, size: true, quantity: true, lineTotalMinor: true, recommendationRequestId: true } },
    },
  });
  await recordTransition(tx, order.id, order.status, "PAID", note);
  await confirmRedemption(tx, order.id);
  await attributePurchase(tx, order.id, updated.items);

  const quantities = new Map<string, number>();
  for (const item of updated.items) quantities.set(item.productId, (quantities.get(item.productId) ?? 0) + item.quantity);
  for (const [productId, quantity] of quantities) {
    await tx.product.update({ where: { id: productId }, data: { salesCount: { increment: quantity } } });
  }

  // Bought lines leave the shopper's bag (anything added since stays).
  await tx.cartItem.deleteMany({ where: { cart: { userId: order.userId, status: "ACTIVE" }, variantId: { in: updated.items.map((item) => item.variantId) } } });
  if (updated.couponCode) await tx.cart.updateMany({ where: { userId: order.userId, status: "ACTIVE", couponCode: updated.couponCode }, data: { couponCode: null } });

  await queueEmail(tx, "order-confirmation", updated.customerEmail, {
    customerName: updated.customerName,
    orderNumber: updated.orderNumber,
    totalMinor: updated.totalMinor,
    items: updated.items.map((item) => ({ name: item.productName, variant: `${item.colorName} / ${item.size}`, quantity: item.quantity, lineTotalMinor: item.lineTotalMinor })),
    orderUrl: appUrl(`/account/orders/${updated.orderNumber}`),
  });
  return { orderNumber: updated.orderNumber, productIds: [...quantities.keys()] };
}

export async function finalizeCapturedPayment(paymentId: string, gatewayPayment: GatewayPayment, source: string): Promise<FinalizeOutcome> {
  const result = await transaction(async (tx) => {
    // The claim: exactly one caller moves the payment to CAPTURED. Postgres re-checks the
    // WHERE after a concurrent claimant commits, so the loser updates zero rows.
    const claimed = await tx.payment.updateMany({
      where: { id: paymentId, status: { in: ["CREATED", "AUTHORIZED", "FAILED"] } },
      data: {
        status: "CAPTURED",
        providerPaymentId: gatewayPayment.id,
        method: gatewayPayment.method,
        instrumentLabel: gatewayPayment.instrumentLabel,
        capturedAt: new Date(),
        failureCode: null,
        failureReason: null,
      },
    });
    if (claimed.count === 0) return { outcome: "ALREADY_FINALIZED" as const };

    const payment = await tx.payment.findUniqueOrThrow({ where: { id: paymentId }, select: { orderId: true, amountMinor: true } });
    const order = await lockOrder(tx, payment.orderId);
    if (!order) throw new Error(`Order missing for payment ${paymentId}`);
    const items = await tx.orderItem.findMany({ where: { orderId: order.id }, select: { variantId: true, quantity: true } });
    await paymentEvent(tx, paymentId, "CAPTURED", source, { providerPaymentId: gatewayPayment.id, method: gatewayPayment.method });

    if (order.status === "PENDING_PAYMENT") {
      await inventory.commitSale(tx, order.id, items);
      const paid = await markOrderPaid(tx, order, `Payment received (${gatewayPayment.instrumentLabel ?? gatewayPayment.method})`);
      return { outcome: "FINALIZED" as const, userId: order.userId, orderId: order.id, ...paid };
    }

    if (order.status === "EXPIRED" || order.status === "CANCELLED") {
      // Money arrived after the reservation lapsed. Sell from free stock if it is still
      // there; otherwise refund automatically rather than oversell.
      if (await inventory.lateSale(tx, order.id, items)) {
        // The customer paid the discounted total, so honour the coupon; re-claim a use if the
        // cap still allows it (the CHECK constraint forbids exceeding usageLimit).
        const revived = await tx.couponRedemption.updateMany({ where: { orderId: order.id, status: "RELEASED" }, data: { status: "PENDING" } });
        if (revived.count > 0) {
          await tx.$executeRaw`
            UPDATE "Coupon" SET "redemptionCount" = "redemptionCount" + 1
            WHERE id = (SELECT "couponId" FROM "CouponRedemption" WHERE "orderId" = ${order.id}::uuid)
              AND ("usageLimit" IS NULL OR "redemptionCount" < "usageLimit")`;
        }
        const paid = await markOrderPaid(tx, order, "Payment received after the reservation window; stock still available");
        return { outcome: "LATE_SALE" as const, userId: order.userId, orderId: order.id, ...paid };
      }
      assertTransition(order.status, "REFUND_PENDING");
      await tx.order.update({ where: { id: order.id }, data: { status: "REFUND_PENDING" } });
      await recordTransition(tx, order.id, order.status, "REFUND_PENDING", "Paid after expiry but items had sold out; refunding automatically");
      const refund = await tx.refund.create({
        data: { orderId: order.id, paymentId, amountMinor: payment.amountMinor, reason: "Items no longer available after payment window", idempotencyKey: `auto-late:${paymentId}` },
      });
      return { outcome: "REFUND_REQUIRED" as const, refundId: refund.id, orderId: order.id };
    }

    // The order was already paid by another attempt: this is a duplicate charge.
    const refund = await tx.refund.create({
      data: { orderId: order.id, paymentId, amountMinor: payment.amountMinor, reason: "Duplicate payment for an order that was already paid", idempotencyKey: `${DUPLICATE_REFUND}${paymentId}` },
    });
    return { outcome: "DUPLICATE_PAYMENT" as const, refundId: refund.id, orderId: order.id };
  });

  if (result.outcome === "FINALIZED" || result.outcome === "LATE_SALE") {
    log.info("payment finalised", { paymentId, orderId: result.orderId, outcome: result.outcome, source });
    for (const productId of result.productIds) {
      await recordEvent({ type: "PURCHASE", subject: { userId: result.userId, sessionId: `order:${result.orderNumber}` }, productId }).catch((error: unknown) =>
        log.warn("purchase event failed", { error }),
      );
    }
    await invalidateRecommendations({ userId: result.userId, sessionId: null });
    invalidateProducts(result.productIds.map((id) => ({ id })));
    kickJobs();
  } else if (result.outcome === "REFUND_REQUIRED" || result.outcome === "DUPLICATE_PAYMENT") {
    log.warn("payment requires refund", { paymentId, orderId: result.orderId, outcome: result.outcome });
    await executeRefund(result.refundId).catch((error: unknown) => log.error("automatic refund failed; will retry", { error }));
  }
  return result.outcome;
}

export async function markPaymentFailed(paymentId: string, gatewayPayment: GatewayPayment, source: string): Promise<void> {
  await transaction(async (tx) => {
    const updated = await tx.payment.updateMany({
      where: { id: paymentId, status: { in: ["CREATED", "AUTHORIZED"] } },
      data: { status: "FAILED", failureCode: gatewayPayment.errorCode, failureReason: gatewayPayment.errorDescription?.slice(0, 300) ?? null, method: gatewayPayment.method },
    });
    if (updated.count > 0) await paymentEvent(tx, paymentId, "FAILED", source, { code: gatewayPayment.errorCode, providerPaymentId: gatewayPayment.id });
  });
}

// ─── Reconciliation ────────────────────────────────────────────────────────────────────────

/**
 * Ask the gateway what actually happened to a payment session. Used when a webhook is late
 * or lost, before releasing an expired reservation, and by the periodic sweep.
 */
export async function reconcilePayment(paymentId: string, source = "RECONCILE"): Promise<FinalizeOutcome | "PENDING" | "FAILED"> {
  const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!payment) throw new NotFoundError("Payment");
  if (payment.status === "CAPTURED" || payment.status === "REFUNDED" || payment.status === "PARTIALLY_REFUNDED") return "ALREADY_FINALIZED";
  const gateway = await getGateway(payment.provider);
  const attempts = await gateway.fetchOrderPayments(payment.providerOrderId);
  const captured = attempts.find((attempt) => attempt.status === "captured");
  if (captured) {
    if (assertGatewayMatches(payment, captured)) {
      await paymentEvent(prisma, payment.id, "AMOUNT_MISMATCH", source, { gatewayAmount: captured.amountMinor });
      return "FAILED";
    }
    return finalizeCapturedPayment(payment.id, captured, source);
  }
  const authorized = attempts.find((attempt) => attempt.status === "authorized");
  if (authorized && !assertGatewayMatches(payment, authorized)) {
    const capturedNow = await gateway.capturePayment(authorized.id, payment.amountMinor, payment.currency);
    if (capturedNow.status === "captured") return finalizeCapturedPayment(payment.id, capturedNow, source);
  }
  const failed = attempts.find((attempt) => attempt.status === "failed");
  if (failed && attempts.every((attempt) => attempt.status === "failed")) {
    await markPaymentFailed(payment.id, failed, source);
    return "FAILED";
  }
  return "PENDING";
}

export async function reconcilePaymentJob(payload: JobPayload<"payment.reconcile">) {
  await reconcilePayment(payload.paymentId);
  const pendingRefunds = await prisma.refund.findMany({ where: { paymentId: payload.paymentId, status: "PENDING", providerRefundId: null }, select: { id: true } });
  for (const refund of pendingRefunds) await executeRefund(refund.id);
}

/**
 * Periodic sweep: sessions not captured after a few minutes, and refunds not yet sent. FAILED
 * sessions are included because the shopper can retry in the same session and succeed. The
 * least recently checked go first, so a backlog of abandoned sessions cannot hide a paid one.
 */
export async function reconcileStalePayments(): Promise<void> {
  const now = Date.now();
  const stale = await prisma.payment.findMany({
    where: { status: { in: ["CREATED", "AUTHORIZED", "FAILED"] }, createdAt: { lt: new Date(now - 3 * 60_000), gt: new Date(now - 2 * 86_400_000) } },
    orderBy: { updatedAt: "asc" },
    select: { id: true },
    take: 50,
  });
  for (const payment of stale) {
    try {
      await reconcilePayment(payment.id);
    } catch (error) {
      log.warn("reconcile failed", { paymentId: payment.id, error });
    }
    await prisma.payment.update({ where: { id: payment.id }, data: { updatedAt: new Date() } });
  }
  const refunds = await prisma.refund.findMany({ where: { status: "PENDING", providerRefundId: null, createdAt: { lt: new Date(now - 2 * 60_000) } }, select: { id: true }, take: 50 });
  for (const refund of refunds) await executeRefund(refund.id).catch((error: unknown) => log.warn("refund retry failed", { refundId: refund.id, error }));
}

// ─── Refunds ───────────────────────────────────────────────────────────────────────────────

const refundableStatuses: OrderStatus[] = ["PAID", "PROCESSING", "DELIVERED"];

/**
 * Start a refund (customer cancellation before dispatch, or an operator decision).
 * Stock is returned for orders that never shipped. The gateway call happens after commit;
 * completion is confirmed synchronously or by the refund.processed webhook.
 */
export async function refundOrder(orderId: string, input: { amountMinor?: number; reason: string; actorUserId?: string | null; restock: boolean; requestId?: string }) {
  const refundId = await transaction(async (tx) => {
    const order = await lockOrder(tx, orderId);
    if (!order) throw new NotFoundError("Order");
    // The gateway rejected the last refund: the operator can send it again.
    const isRetry = order.status === "REFUND_PENDING" && (await tx.refund.count({ where: { orderId, status: "PENDING" } })) === 0;
    if (!isRetry && !refundableStatuses.includes(order.status)) throw new ConflictError("Only paid orders can be refunded.");
    // A payment with a refund on its way (a returned duplicate charge) is already spoken for.
    const payment = await tx.payment.findFirst({
      where: { orderId, status: { in: ["CAPTURED", "PARTIALLY_REFUNDED"] }, refunds: { none: { status: "PENDING" } } },
      orderBy: { capturedAt: "desc" },
    });
    if (!payment?.providerPaymentId) throw new ConflictError("No captured payment was found for this order.");
    const refundable = payment.amountMinor - payment.refundedMinor;
    const amount = input.amountMinor ?? refundable;
    if (!Number.isInteger(amount) || amount <= 0 || amount > refundable) throw new ValidationError("Enter a refund amount up to the amount paid.");

    const previous = await tx.refund.count({ where: { orderId } });
    const refund = await tx.refund.create({
      data: { orderId, paymentId: payment.id, amountMinor: amount, reason: input.reason.slice(0, 300), actorUserId: input.actorUserId ?? null, idempotencyKey: `refund:${orderId}:${previous + 1}` },
    });
    if (input.restock && (order.status === "PAID" || order.status === "PROCESSING")) {
      const items = await tx.orderItem.findMany({ where: { orderId }, select: { variantId: true, quantity: true } });
      await inventory.restock(tx, orderId, items, input.reason, input.actorUserId ?? undefined);
    }
    if (!isRetry) assertTransition(order.status, "REFUND_PENDING");
    await tx.order.update({ where: { id: orderId }, data: { status: "REFUND_PENDING", cancelledAt: new Date(), cancellationReason: input.reason.slice(0, 300) } });
    await recordTransition(tx, orderId, order.status, "REFUND_PENDING", input.reason, input.actorUserId);
    if (input.actorUserId && input.actorUserId !== order.userId) {
      await audit(tx, { actorUserId: input.actorUserId, action: "order.refund", entityType: "Order", entityId: orderId, requestId: input.requestId, changes: { amountMinor: amount, reason: input.reason, restock: input.restock } });
    }
    return refund.id;
  });
  const productIds = (await prisma.orderItem.findMany({ where: { orderId }, select: { productId: true } })).map((item) => item.productId);
  invalidateProducts([...new Set(productIds)].map((id) => ({ id })));
  await executeRefund(refundId).catch(async (error: unknown) => {
    log.error("refund call failed; queued for retry", { refundId, error });
    const refund = await prisma.refund.findUnique({ where: { id: refundId }, select: { paymentId: true } });
    if (refund) await enqueueJob(prisma, "payment.reconcile", { paymentId: refund.paymentId }, { runAt: new Date(Date.now() + 60_000), dedupeKey: `reconcile:${refund.paymentId}:${windowKey(60_000)}` });
  });
  return refundId;
}

/** Send a PENDING refund to the gateway, once: a second worker waits on the lock and then sees the stored provider id. */
export async function executeRefund(refundId: string): Promise<void> {
  const sent = await transaction(async (tx) => {
    await advisoryLock(tx, `refund:${refundId}`);
    const refund = await tx.refund.findUnique({ where: { id: refundId }, include: { payment: true } });
    if (!refund || refund.status !== "PENDING" || refund.providerRefundId) return null;
    if (!refund.payment.providerPaymentId) throw new Error("Payment has no provider id");
    const gateway = await getGateway(refund.payment.provider);
    const result = await gateway.refund(refund.payment.providerPaymentId, refund.amountMinor, { orderId: refund.orderId, refundId: refund.id });
    await tx.refund.updateMany({ where: { id: refundId, providerRefundId: null }, data: { providerRefundId: result.providerRefundId } });
    return result;
  }, { timeoutMs: 20_000 });
  if (sent?.status === "processed") await completeRefund(sent.providerRefundId, "SYSTEM");
  if (sent?.status === "failed") await failRefund(sent.providerRefundId);
}

/** A webhook can arrive before executeRefund has stored the provider's id; `refundId` is ours, echoed back in the notes. */
async function findPendingRefund(db: Db, providerRefundId: string, refundId?: string) {
  const match: Prisma.RefundWhereInput[] = [{ providerRefundId }];
  if (refundId) match.push({ id: refundId, providerRefundId: null });
  return db.refund.findFirst({ where: { status: "PENDING", OR: match } });
}

/** Mark a refund processed (synchronous gateway response or refund.processed webhook). */
export async function completeRefund(providerRefundId: string, source: string, refundId?: string): Promise<void> {
  const done = await transaction(async (tx) => {
    const refund = await findPendingRefund(tx, providerRefundId, refundId);
    if (!refund) return null;
    const updated = await tx.refund.updateMany({ where: { id: refund.id, status: "PENDING" }, data: { status: "PROCESSED", processedAt: new Date(), providerRefundId } });
    if (updated.count === 0) return null;
    const payment = await tx.payment.update({ where: { id: refund.paymentId }, data: { refundedMinor: { increment: refund.amountMinor } } });
    const fullyRefunded = payment.refundedMinor >= payment.amountMinor;
    await tx.payment.update({ where: { id: payment.id }, data: { status: fullyRefunded ? "REFUNDED" : "PARTIALLY_REFUNDED" } });
    await paymentEvent(tx, payment.id, "REFUND_PROCESSED", source, { providerRefundId, amountMinor: refund.amountMinor });
    const order = await lockOrder(tx, refund.orderId);
    // Returning a duplicate charge does not settle the order's own refund.
    if (order?.status === "REFUND_PENDING" && !refund.idempotencyKey.startsWith(DUPLICATE_REFUND)) {
      await tx.order.update({ where: { id: refund.orderId }, data: { status: "REFUNDED" } });
      await recordTransition(tx, refund.orderId, "REFUND_PENDING", "REFUNDED", "Refund processed to the original payment method");
      const details = await tx.order.findUniqueOrThrow({ where: { id: refund.orderId }, select: { orderNumber: true, customerEmail: true, customerName: true } });
      await queueEmail(tx, "order-cancelled", details.customerEmail, {
        customerName: details.customerName,
        orderNumber: details.orderNumber,
        refundMinor: refund.amountMinor,
        orderUrl: appUrl(`/account/orders/${details.orderNumber}`),
      });
    }
    return refund.orderId;
  });
  if (done) kickJobs();
}

export async function failRefund(providerRefundId: string, refundId?: string): Promise<void> {
  const refund = await findPendingRefund(prisma, providerRefundId, refundId);
  if (!refund) return;
  await prisma.refund.updateMany({ where: { id: refund.id, status: "PENDING" }, data: { status: "FAILED", providerRefundId } });
  log.error("refund rejected by the gateway", { refundId: refund.id, orderId: refund.orderId });
}

// ─── Mock gateway (development / E2E only) ─────────────────────────────────────────────────

export const simulateSchema = z.object({
  providerOrderId: z.string().min(6).max(100),
  method: z.enum(["CARD", "UPI"]),
  outcome: z.enum(["success", "failure"]),
});

/**
 * Stand-in for the customer completing Razorpay Checkout. Returns the same triple the real
 * Checkout handler receives, then delivers a signed webhook through the real webhook
 * pipeline a moment later, so both confirmation paths (and their idempotency) are exercised.
 */
export async function simulateMockPayment(userId: string, rawInput: unknown) {
  const parsed = simulateSchema.safeParse(rawInput);
  if (!parsed.success) throw ValidationError.fromZod(parsed.error);
  const payment = await prisma.payment.findUnique({ where: { providerOrderId: parsed.data.providerOrderId }, include: { order: { select: { userId: true } } } });
  if (!payment || payment.order.userId !== userId || payment.provider !== "MOCK") throw new NotFoundError("Payment session");
  const gateway = (await getGateway("MOCK" as PaymentProvider)) as MockGateway;
  const { payment: simulated, signature } = await gateway.simulatePayment(payment.providerOrderId, parsed.data.method, parsed.data.outcome);
  const webhook = gateway.buildWebhook(simulated);
  const deliver = async () => {
    await new Promise((resolve) => setTimeout(resolve, 1_200));
    const { processWebhook } = await import("@/server/payments/webhook.service");
    await processWebhook("MOCK", webhook.body, webhook.signature, webhook.eventId);
  };
  try {
    after(() => deliver().catch((error: unknown) => log.warn("mock webhook delivery failed", { error })));
  } catch {
    void deliver().catch((error: unknown) => log.warn("mock webhook delivery failed", { error }));
  }
  return {
    providerPaymentId: simulated.id,
    signature,
    error: signature ? null : { code: simulated.errorCode, description: simulated.errorDescription },
  };
}
