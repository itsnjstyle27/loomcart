import type { OrderStatus } from "@/generated/prisma/enums";
import { ConflictError } from "@/server/errors";

/**
 * Order state machine. Orders are immutable commercial records; the only thing that moves
 * is status, and only along these edges. Every transition is also written to OrderEvent.
 *
 *   PENDING_PAYMENT ─┬─▶ PAID ─▶ PROCESSING ─▶ SHIPPED ─▶ DELIVERED
 *                    ├─▶ EXPIRED (reservation lapsed)        │
 *                    └─▶ CANCELLED                            ▼
 *   PAID / PROCESSING ─▶ REFUND_PENDING ─▶ REFUNDED   (DELIVERED → REFUND_PENDING: returns)
 *   EXPIRED / CANCELLED ─▶ PAID       (late capture with stock still available)
 *   EXPIRED / CANCELLED ─▶ REFUND_PENDING  (late capture, stock gone → automatic refund)
 */
const transitions: Record<OrderStatus, readonly OrderStatus[]> = {
  PENDING_PAYMENT: ["PAID", "EXPIRED", "CANCELLED"],
  PAID: ["PROCESSING", "SHIPPED", "REFUND_PENDING"],
  PROCESSING: ["SHIPPED", "REFUND_PENDING"],
  SHIPPED: ["DELIVERED"],
  DELIVERED: ["REFUND_PENDING"],
  EXPIRED: ["PAID", "REFUND_PENDING"],
  CANCELLED: ["PAID", "REFUND_PENDING"],
  REFUND_PENDING: ["REFUNDED"],
  REFUNDED: [],
};

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return transitions[from].includes(to);
}

export function assertTransition(from: OrderStatus, to: OrderStatus): void {
  if (!canTransition(from, to)) throw new ConflictError(`An order cannot move from ${from.replaceAll("_", " ").toLowerCase()} to ${to.replaceAll("_", " ").toLowerCase()}.`);
}

export function nextStatuses(from: OrderStatus): readonly OrderStatus[] {
  return transitions[from];
}

/** Customers may cancel before dispatch; paid orders are refunded. */
export function customerCanCancel(status: OrderStatus): boolean {
  return status === "PENDING_PAYMENT" || status === "PAID" || status === "PROCESSING";
}

/** Fulfilment transitions an operator may trigger by hand (payment-driven ones are automatic). */
export const fulfilmentTransitions: Partial<Record<OrderStatus, OrderStatus[]>> = {
  PAID: ["PROCESSING", "SHIPPED"],
  PROCESSING: ["SHIPPED"],
  SHIPPED: ["DELIVERED"],
};

export const statusLabels: Record<OrderStatus, string> = {
  PENDING_PAYMENT: "Awaiting payment",
  PAID: "Confirmed",
  PROCESSING: "Preparing",
  SHIPPED: "Shipped",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
  EXPIRED: "Payment window expired",
  REFUND_PENDING: "Refund in progress",
  REFUNDED: "Refunded",
};
