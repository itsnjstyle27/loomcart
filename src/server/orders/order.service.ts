import type { OrderStatus } from "@/generated/prisma/enums";
import type { Prisma } from "@/generated/prisma/client";
import { prisma, transaction, type Db } from "@/server/db/client";
import { ConflictError, NotFoundError, ValidationError } from "@/server/errors";
import * as inventory from "@/server/inventory/inventory.service";
import { releaseRedemption } from "@/server/pricing/coupon.service";
import { assertTransition, customerCanCancel, fulfilmentTransitions, statusLabels } from "@/server/orders/order-state";
import { audit } from "@/server/audit/audit.service";
import { appUrl } from "@/server/config/env";
import { queueEmail } from "@/server/notifications/notification.service";
import { kickJobs } from "@/server/jobs/queue";
import { invalidateProducts } from "@/server/cache/invalidation";
import { logger } from "@/server/observability/logger";
import { unsplashUrl } from "@/shared/images";
import type { OrderDetailDTO, OrderSummaryDTO, ShippingAddressSnapshot } from "@/shared/types/orders";

/**
 * OrderService: queries scoped to the owner, lifecycle transitions through the state machine,
 * and reservation expiry. Payment-driven transitions (PAID, refunds) live in PaymentService.
 */
const log = logger.child("orders");

/** Lock the order row for the rest of the transaction and return its status. */
export async function lockOrder(db: Db, orderId: string) {
  const rows = await db.$queryRaw<{ id: string; status: OrderStatus; userId: string }[]>`
    SELECT id, status, "userId" FROM "Order" WHERE id = ${orderId}::uuid FOR UPDATE`;
  return rows[0] ?? null;
}

export async function recordTransition(db: Db, orderId: string, from: OrderStatus | null, to: OrderStatus, note?: string, actorUserId?: string | null) {
  await db.orderEvent.create({ data: { orderId, fromStatus: from, toStatus: to, note: note ?? null, actorUserId: actorUserId ?? null } });
}

/**
 * Release a PENDING_PAYMENT order (expired or cancelled): stock and coupon use go back.
 * Idempotent and race-safe: the status is checked under the row lock, so a payment being
 * finalised concurrently either wins (order PAID, nothing released) or loses cleanly.
 */
export async function releasePendingOrder(orderId: string, to: "EXPIRED" | "CANCELLED", reason: string, actorUserId?: string | null): Promise<boolean> {
  const result = await transaction(async (tx) => {
    const order = await lockOrder(tx, orderId);
    if (!order || order.status !== "PENDING_PAYMENT") return null;
    const items = await tx.orderItem.findMany({ where: { orderId }, select: { variantId: true, quantity: true, productId: true } });
    await inventory.release(tx, orderId, items, reason);
    await releaseRedemption(tx, orderId);
    await tx.order.update({
      where: { id: orderId },
      data: { status: to, cancelledAt: new Date(), cancellationReason: reason, reservationExpiresAt: null },
    });
    await recordTransition(tx, orderId, "PENDING_PAYMENT", to, reason, actorUserId);
    return items.map((item) => item.productId);
  });
  if (result) invalidateProducts([...new Set(result)].map((id) => ({ id })));
  return result !== null;
}

/**
 * Release an order nobody paid. A capture may be in flight (slow UPI approval, lost callback),
 * so the gateway is asked first. Returns false when the order was paid or already closed.
 */
export async function releaseUnpaidOrder(orderId: string, to: "EXPIRED" | "CANCELLED", reason: string, actorUserId?: string | null): Promise<boolean> {
  const { reconcilePayment } = await import("@/server/payments/payment.service");
  const payments = await prisma.payment.findMany({ where: { orderId, status: { in: ["CREATED", "AUTHORIZED", "FAILED"] } }, select: { id: true } });
  for (const payment of payments) {
    try {
      await reconcilePayment(payment.id);
    } catch (error) {
      log.warn("reconcile before release failed", { orderId, error });
    }
  }
  return releasePendingOrder(orderId, to, reason, actorUserId);
}

/** Job: release reservations whose payment window lapsed. */
export async function expireStaleReservations(): Promise<void> {
  const due = await prisma.order.findMany({
    where: { status: "PENDING_PAYMENT", reservationExpiresAt: { lt: new Date() } },
    select: { id: true },
    take: 100,
  });
  if (due.length === 0) return;
  let expired = 0;
  for (const order of due) {
    if (await releaseUnpaidOrder(order.id, "EXPIRED", "Payment not completed within the reservation window")) expired += 1;
  }
  log.info("expired stale reservations", { expired, checked: due.length });
}

// ─── Queries ───────────────────────────────────────────────────────────────────────────────

const detailInclude = {
  items: { orderBy: { productName: "asc" } },
  payments: { orderBy: { createdAt: "desc" }, take: 1 },
  refunds: { orderBy: { createdAt: "desc" } },
  timeline: { orderBy: { createdAt: "asc" } },
} satisfies Prisma.OrderInclude;

type OrderWithDetail = Prisma.OrderGetPayload<{ include: typeof detailInclude }>;

function toSummary(order: { id: string; orderNumber: string; status: OrderStatus; createdAt: Date; totalMinor: number; items: { quantity: number; imageUrl: string | null }[] }): OrderSummaryDTO {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    status: order.status,
    statusLabel: statusLabels[order.status],
    placedAt: order.createdAt.toISOString(),
    totalMinor: order.totalMinor,
    itemCount: order.items.reduce((sum, item) => sum + item.quantity, 0),
    previewImages: order.items.slice(0, 4).flatMap((item) => (item.imageUrl ? [unsplashUrl(item.imageUrl)] : [])),
  };
}

export function toOrderDetail(order: OrderWithDetail): OrderDetailDTO {
  const payment = order.payments[0];
  return {
    ...toSummary(order),
    subtotalMinor: order.subtotalMinor,
    discountMinor: order.discountMinor,
    shippingMinor: order.shippingMinor,
    taxMinor: order.taxMinor,
    couponCode: order.couponCode,
    shippingMethodName: order.shippingMethodName,
    shippingAddress: order.shippingAddress as ShippingAddressSnapshot,
    customerEmail: order.customerEmail,
    customerName: order.customerName,
    items: order.items.map((item) => ({
      id: item.id,
      productName: item.productName,
      productSlug: item.productSlug,
      brandName: item.brandName,
      sku: item.sku,
      colorName: item.colorName,
      size: item.size,
      imageUrl: item.imageUrl ? unsplashUrl(item.imageUrl) : null,
      unitPriceMinor: item.unitPriceMinor,
      quantity: item.quantity,
      lineSubtotalMinor: item.lineSubtotalMinor,
      discountMinor: item.discountMinor,
      taxRateBps: item.taxRateBps,
      taxMinor: item.taxMinor,
      lineTotalMinor: item.lineTotalMinor,
    })),
    payment: payment
      ? { status: payment.status, method: payment.method, instrumentLabel: payment.instrumentLabel, provider: payment.provider, capturedAt: payment.capturedAt?.toISOString() ?? null }
      : null,
    refunds: order.refunds.map((refund) => ({ amountMinor: refund.amountMinor, status: refund.status, reason: refund.reason, createdAt: refund.createdAt.toISOString() })),
    timeline: order.timeline.map((event) => ({ status: event.toStatus, label: statusLabels[event.toStatus], note: event.note, at: event.createdAt.toISOString() })),
    tracking: order.trackingCarrier && order.trackingNumber ? { carrier: order.trackingCarrier, number: order.trackingNumber } : null,
    canCancel: customerCanCancel(order.status),
    canPay: order.status === "PENDING_PAYMENT" && Boolean(order.reservationExpiresAt && order.reservationExpiresAt > new Date()),
    reservationExpiresAt: order.reservationExpiresAt?.toISOString() ?? null,
    paidAt: order.paidAt?.toISOString() ?? null,
    shippedAt: order.shippedAt?.toISOString() ?? null,
    deliveredAt: order.deliveredAt?.toISOString() ?? null,
  };
}

export async function listOrdersForUser(userId: string, page = 1) {
  const take = 10;
  const [orders, total] = await Promise.all([
    prisma.order.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * take,
      take,
      select: { id: true, orderNumber: true, status: true, createdAt: true, totalMinor: true, items: { select: { quantity: true, imageUrl: true } } },
    }),
    prisma.order.count({ where: { userId } }),
  ]);
  return { orders: orders.map(toSummary), total, page, pageCount: Math.max(1, Math.ceil(total / take)) };
}

/** Owner-scoped: another customer's order number is simply "not found". */
export async function getOrderForUser(userId: string, orderNumber: string): Promise<OrderDetailDTO> {
  const order = await prisma.order.findFirst({ where: { orderNumber, userId }, include: detailInclude });
  if (!order) throw new NotFoundError("Order");
  return toOrderDetail(order);
}

export async function getOrderById(orderId: string): Promise<OrderDetailDTO> {
  const order = await prisma.order.findUnique({ where: { id: orderId }, include: detailInclude });
  if (!order) throw new NotFoundError("Order");
  return toOrderDetail(order);
}

// ─── Cancellation ──────────────────────────────────────────────────────────────────────────

export async function cancelOrderForCustomer(userId: string, orderNumber: string, reason: string): Promise<OrderDetailDTO> {
  const order = await prisma.order.findFirst({ where: { orderNumber, userId }, select: { id: true, status: true } });
  if (!order) throw new NotFoundError("Order");
  if (!customerCanCancel(order.status)) throw new ConflictError("This order can no longer be cancelled. Contact us about a return instead.");
  const note = reason.trim().slice(0, 300) || "Cancelled by customer";
  const released = order.status === "PENDING_PAYMENT" && (await releaseUnpaidOrder(order.id, "CANCELLED", note, userId));
  if (!released) {
    const { refundOrder } = await import("@/server/payments/payment.service");
    await refundOrder(order.id, { reason: note, actorUserId: userId, restock: true });
  }
  return getOrderForUser(userId, orderNumber);
}

// ─── Fulfilment (admin) ────────────────────────────────────────────────────────────────────

export async function transitionFulfilment(input: {
  orderId: string;
  to: OrderStatus;
  actorUserId: string;
  trackingCarrier?: string;
  trackingNumber?: string;
  note?: string;
  requestId?: string;
}): Promise<OrderDetailDTO> {
  await transaction(async (tx) => {
    const order = await lockOrder(tx, input.orderId);
    if (!order) throw new NotFoundError("Order");
    const allowed = fulfilmentTransitions[order.status] ?? [];
    if (!allowed.includes(input.to)) {
      assertTransition(order.status, input.to); // illegal edge → descriptive ConflictError
      throw new ConflictError("This status is set automatically by payment processing."); // legal but payment-driven
    }
    if (input.to === "SHIPPED" && (!input.trackingCarrier?.trim() || !input.trackingNumber?.trim())) {
      throw new ValidationError("Add the carrier and tracking number to mark an order shipped.");
    }
    const now = new Date();
    const updated = await tx.order.update({
      where: { id: input.orderId },
      data: {
        status: input.to,
        ...(input.to === "SHIPPED" ? { shippedAt: now, trackingCarrier: input.trackingCarrier!.trim().slice(0, 80), trackingNumber: input.trackingNumber!.trim().slice(0, 80) } : {}),
        ...(input.to === "DELIVERED" ? { deliveredAt: now } : {}),
      },
      select: { orderNumber: true, customerEmail: true, customerName: true, trackingCarrier: true, trackingNumber: true },
    });
    await recordTransition(tx, input.orderId, order.status, input.to, input.note ?? (input.to === "SHIPPED" ? `Shipped via ${input.trackingCarrier}` : undefined), input.actorUserId);
    await audit(tx, {
      actorUserId: input.actorUserId,
      action: "order.status",
      entityType: "Order",
      entityId: input.orderId,
      requestId: input.requestId,
      changes: { from: order.status, to: input.to, trackingCarrier: input.trackingCarrier, trackingNumber: input.trackingNumber },
    });
    if (input.to === "SHIPPED" && updated.trackingCarrier && updated.trackingNumber) {
      await queueEmail(tx, "order-shipped", updated.customerEmail, {
        customerName: updated.customerName,
        orderNumber: updated.orderNumber,
        carrier: updated.trackingCarrier,
        trackingNumber: updated.trackingNumber,
        orderUrl: appUrl(`/account/orders/${updated.orderNumber}`),
      });
    }
  });
  kickJobs();
  return getOrderById(input.orderId);
}

export async function listOrdersAdmin(input: { status?: OrderStatus; q?: string; page?: number }) {
  const take = 25;
  const page = Math.max(1, input.page ?? 1);
  const where: Prisma.OrderWhereInput = {
    ...(input.status ? { status: input.status } : {}),
    ...(input.q
      ? { OR: [{ orderNumber: { contains: input.q.toUpperCase() } }, { customerEmail: { contains: input.q.toLowerCase() } }, { customerName: { contains: input.q, mode: "insensitive" } }] }
      : {}),
  };
  const [orders, total, counts] = await Promise.all([
    prisma.order.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * take,
      take,
      select: {
        id: true,
        orderNumber: true,
        status: true,
        createdAt: true,
        totalMinor: true,
        customerName: true,
        customerEmail: true,
        items: { select: { quantity: true, imageUrl: true } },
        payments: { orderBy: { createdAt: "desc" }, take: 1, select: { status: true, method: true } },
      },
    }),
    prisma.order.count({ where }),
    prisma.order.groupBy({ by: ["status"], _count: { _all: true } }),
  ]);
  return {
    orders: orders.map((order) => ({ ...toSummary(order), customerName: order.customerName, customerEmail: order.customerEmail, paymentStatus: order.payments[0]?.status ?? null, paymentMethod: order.payments[0]?.method ?? null })),
    total,
    page,
    pageCount: Math.max(1, Math.ceil(total / take)),
    statusCounts: Object.fromEntries(counts.map((row) => [row.status, row._count._all])) as Partial<Record<OrderStatus, number>>,
  };
}

/** Operator view: the customer-facing detail plus every payment attempt and gateway event. */
export async function getOrderForAdmin(orderNumber: string) {
  const order = await prisma.order.findUnique({ where: { orderNumber }, include: detailInclude });
  if (!order) throw new NotFoundError("Order");
  const payments = await prisma.payment.findMany({
    where: { orderId: order.id },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      provider: true,
      status: true,
      method: true,
      instrumentLabel: true,
      amountMinor: true,
      refundedMinor: true,
      providerOrderId: true,
      providerPaymentId: true,
      createdAt: true,
      capturedAt: true,
      events: { orderBy: { createdAt: "asc" }, select: { id: true, type: true, source: true, createdAt: true } },
      refunds: { where: { status: "PENDING" }, select: { id: true } },
    },
  });
  // The same rules as refundOrder: the latest captured payment without a refund on its way,
  // and an order whose refund was rejected can be refunded again.
  const [refundable] = payments
    .filter((payment) => (payment.status === "CAPTURED" || payment.status === "PARTIALLY_REFUNDED") && payment.refunds.length === 0)
    .sort((a, b) => Number(b.capturedAt) - Number(a.capturedAt));
  const canRefund = ["PAID", "PROCESSING", "DELIVERED"].includes(order.status) || (order.status === "REFUND_PENDING" && !order.refunds.some((refund) => refund.status === "PENDING"));
  return {
    detail: toOrderDetail(order),
    userId: order.userId,
    checkoutKey: order.checkoutKey,
    payments: payments.map((payment) => ({
      ...payment,
      createdAt: payment.createdAt.toISOString(),
      capturedAt: payment.capturedAt?.toISOString() ?? null,
      events: payment.events.map((event) => ({ ...event, createdAt: event.createdAt.toISOString() })),
    })),
    nextStatuses: fulfilmentTransitions[order.status] ?? [],
    refundableMinor: canRefund && refundable ? refundable.amountMinor - refundable.refundedMinor : 0,
  };
}
