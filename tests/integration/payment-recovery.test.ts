import { afterEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/server/db/client";
import { addToCart, applyCoupon } from "@/server/cart/cart.service";
import { placeOrder, previewCheckout } from "@/server/checkout/checkout.service";
import { cancelOrderForCustomer, expireStaleReservations } from "@/server/orders/order.service";
import { createPaymentSession, executeRefund, reconcileStalePayments, refundOrder, verifyClientPayment } from "@/server/payments/payment.service";
import { processWebhook } from "@/server/payments/webhook.service";
import { getGateway } from "@/server/payments/gateway";
import { webhookSignature } from "@/server/payments/signatures";
import type { MockGateway } from "@/server/payments/mock.gateway";
import { ConflictError } from "@/server/errors";
import { checkoutKey, createCatalog, createUser, subjectFor } from "../support/fixtures";

type Shopper = Awaited<ReturnType<typeof createUser>>;
type Placed = Awaited<ReturnType<typeof placeOrder>>;

const mockGateway = async () => (await getGateway("MOCK")) as MockGateway;
const orderStatus = async (id: string) => (await prisma.order.findUniqueOrThrow({ where: { id } })).status;
const stockOf = async (productId: string) => prisma.productVariant.findFirstOrThrow({ where: { productId }, select: { stockQuantity: true, reservedQuantity: true } });

async function fillBag(user: Shopper, productId: string, quantity = 1) {
  await addToCart({ userId: user.id, guestToken: null }, { productId, size: "M", quantity }, subjectFor(user.id));
}

const checkout = (user: Shopper) => placeOrder(user.id, { addressId: user.addressId, shippingMethod: "STANDARD", checkoutKey: checkoutKey() }, { email: user.email, name: user.name });

async function shopperWithOrder(stock = 10) {
  const { products } = await createCatalog([{ slug: "tee", stock }]);
  const productId = products[0]!.id;
  const user = await createUser();
  await fillBag(user, productId);
  return { user, productId, placed: await checkout(user) };
}

/** The shopper pays, but the browser callback and the webhook are both lost. */
async function payWithoutCallback(user: Shopper, placed: Placed) {
  const session = await createPaymentSession(user.id, placed.orderId);
  const { payment, signature } = await (await mockGateway()).simulatePayment(session.providerOrderId, "UPI", "success");
  return { orderId: placed.orderId, providerOrderId: session.providerOrderId, providerPaymentId: payment.id, signature: signature! };
}

async function paidOrder(stock = 10) {
  const context = await shopperWithOrder(stock);
  await verifyClientPayment(context.user.id, await payWithoutCallback(context.user, context.placed));
  return context;
}

async function declineOnce(user: Shopper, placed: Placed) {
  const session = await createPaymentSession(user.id, placed.orderId);
  const gateway = await mockGateway();
  const { payment } = await gateway.simulatePayment(session.providerOrderId, "CARD", "failure");
  const webhook = gateway.buildWebhook(payment);
  await processWebhook("MOCK", webhook.body, webhook.signature, webhook.eventId);
}

async function sendRefundWebhook(event: "refund.processed" | "refund.failed", entity: { id: string; payment_id: string; notes?: unknown }) {
  const body = JSON.stringify({ entity: "event", event, payload: { refund: { entity } } });
  return processWebhook("MOCK", body, webhookSignature(process.env.MOCK_PAYMENT_SECRET!, body), `evt_${checkoutKey()}`);
}

afterEach(() => vi.restoreAllMocks());

describe("lost payment confirmations", () => {
  it("finds a payment that succeeded after a declined attempt", async () => {
    const { user, placed } = await shopperWithOrder();
    await declineOnce(user, placed);
    await payWithoutCallback(user, placed);
    await prisma.payment.updateMany({ data: { createdAt: new Date(Date.now() - 5 * 60_000) } });

    await reconcileStalePayments();
    expect(await orderStatus(placed.orderId)).toBe("PAID");
  });

  it("does not expire an order that was paid after a declined attempt", async () => {
    const { user, placed, productId } = await shopperWithOrder();
    await declineOnce(user, placed);
    await payWithoutCallback(user, placed);
    await prisma.order.update({ where: { id: placed.orderId }, data: { reservationExpiresAt: new Date(Date.now() - 60_000) } });

    await expireStaleReservations();
    expect(await orderStatus(placed.orderId)).toBe("PAID");
    expect(await stockOf(productId)).toEqual({ stockQuantity: 9, reservedQuantity: 0 });
  });

  it("reaches every open session when there are more than one sweep can hold", async () => {
    const { productId, placed: abandoned } = await shopperWithOrder();
    await prisma.payment.createMany({
      data: Array.from({ length: 60 }, (_, index) => ({ orderId: abandoned.orderId, provider: "MOCK" as const, amountMinor: 100, providerOrderId: `order_abandoned_${index}` })),
    });
    const user = await createUser();
    await fillBag(user, productId);
    const placed = await checkout(user);
    await payWithoutCallback(user, placed);
    await prisma.payment.updateMany({ data: { createdAt: new Date(Date.now() - 10 * 60_000) } });

    await reconcileStalePayments();
    await reconcileStalePayments();
    expect(await orderStatus(placed.orderId)).toBe("PAID");
  });

  it("does not fulfil an order whose payment the gateway already refunded", async () => {
    const { user, placed } = await shopperWithOrder();
    const input = await payWithoutCallback(user, placed);
    const gateway = await mockGateway();
    await gateway.refund(input.providerPaymentId, placed.totalMinor);

    await verifyClientPayment(user.id, input);
    expect(await orderStatus(placed.orderId)).toBe("PENDING_PAYMENT");
  });

  it("refuses a second checkout when the earlier order turns out to be paid", async () => {
    const { user, placed } = await shopperWithOrder();
    await payWithoutCallback(user, placed);

    await expect(checkout(user)).rejects.toBeInstanceOf(ConflictError);
    expect(await orderStatus(placed.orderId)).toBe("PAID");
    expect(await prisma.order.count()).toBe(1);
  });

  it("refunds instead of releasing when a cancelled order was already paid", async () => {
    const { user, placed, productId } = await shopperWithOrder();
    await payWithoutCallback(user, placed);

    const order = await cancelOrderForCustomer(user.id, placed.orderNumber, "Changed my mind");
    expect(order.status).toBe("REFUNDED");
    expect(await stockOf(productId)).toEqual({ stockQuantity: 10, reservedQuantity: 0 });
  });
});

describe("retrying a checkout", () => {
  it("does not count the shopper's own unpaid order against their bag", async () => {
    const { products } = await createCatalog([{ slug: "last-one", stock: 1 }]);
    const user = await createUser();
    await fillBag(user, products[0]!.id);
    await applyCoupon({ userId: user.id, guestToken: null }, "WELCOME10");
    await checkout(user);

    const preview = await previewCheckout(user.id);
    expect(preview.cart.hasIssues).toBe(false);
    expect(preview.cart.coupon).toMatchObject({ code: "WELCOME10", applied: true });
    expect(preview.priced?.discountMinor).toBe(179_00);

    const retried = await checkout(user);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: retried.orderId } })).discountMinor).toBe(179_00);
    expect(await stockOf(products[0]!.id)).toEqual({ stockQuantity: 1, reservedQuantity: 1 });
  });

  it("still blocks the bag when someone else holds the last unit", async () => {
    const { products } = await createCatalog([{ slug: "last-one", stock: 1 }]);
    const [first, second] = await Promise.all([createUser(), createUser()]);
    await fillBag(first, products[0]!.id);
    await fillBag(second, products[0]!.id);
    await checkout(first);
    expect((await previewCheckout(second.id)).cart.lines[0]?.issue).toBe("OUT_OF_STOCK");
  });

  it("applies a one-per-customer code once under concurrent checkouts", async () => {
    const { products } = await createCatalog([{ slug: "tee", stock: 20 }]);
    const user = await createUser();
    await fillBag(user, products[0]!.id);
    await applyCoupon({ userId: user.id, guestToken: null }, "WELCOME10");
    await Promise.allSettled(Array.from({ length: 4 }, () => checkout(user)));
    expect(await prisma.couponRedemption.count({ where: { status: { in: ["PENDING", "APPLIED"] } } })).toBe(1);
  });
});

describe("refunds", () => {
  it("sends one refund to the gateway when two workers pick it up", async () => {
    const { placed } = await paidOrder();
    const payment = await prisma.payment.findFirstOrThrow({ where: { orderId: placed.orderId } });
    const refund = await prisma.refund.create({ data: { orderId: placed.orderId, paymentId: payment.id, amountMinor: 100, reason: "Test", idempotencyKey: "refund-race" } });
    const send = vi.spyOn(await getGateway("MOCK"), "refund").mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 150));
      return { providerRefundId: `rfnd_${checkoutKey()}`, status: "pending" };
    });

    await Promise.all([executeRefund(refund.id), executeRefund(refund.id)]);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("matches a refund webhook that arrives before the refund id was saved", async () => {
    const { placed, user } = await paidOrder();
    vi.spyOn(await getGateway("MOCK"), "refund").mockRejectedValue(new Error("connection reset"));
    await refundOrder(placed.orderId, { reason: "Changed my mind", restock: true, actorUserId: user.id });
    const refund = await prisma.refund.findFirstOrThrow({ include: { payment: true } });
    expect(refund).toMatchObject({ status: "PENDING", providerRefundId: null });

    await sendRefundWebhook("refund.processed", { id: "rfnd_early", payment_id: refund.payment.providerPaymentId!, notes: { orderId: placed.orderId, refundId: refund.id } });
    expect(await orderStatus(placed.orderId)).toBe("REFUNDED");
    expect(await prisma.refund.findUniqueOrThrow({ where: { id: refund.id } })).toMatchObject({ status: "PROCESSED", providerRefundId: "rfnd_early" });
  });

  it("ignores a refund made in the provider dashboard", async () => {
    const { placed } = await paidOrder();
    const payment = await prisma.payment.findFirstOrThrow({ where: { orderId: placed.orderId } });
    await sendRefundWebhook("refund.processed", { id: "rfnd_dashboard", payment_id: payment.providerPaymentId!, notes: [] });
    expect(await orderStatus(placed.orderId)).toBe("PAID");
  });

  it("lets an operator retry a refund the provider rejected, without restocking twice", async () => {
    const { placed, productId } = await paidOrder();
    const operator = await createUser({ role: "ADMIN" });
    vi.spyOn(await getGateway("MOCK"), "refund").mockResolvedValueOnce({ providerRefundId: "rfnd_rejected", status: "failed" });
    await refundOrder(placed.orderId, { reason: "Damaged in storage", restock: true, actorUserId: operator.id });
    expect(await orderStatus(placed.orderId)).toBe("REFUND_PENDING");
    expect((await prisma.refund.findFirstOrThrow()).status).toBe("FAILED");

    await refundOrder(placed.orderId, { reason: "Second attempt", restock: true, actorUserId: operator.id });
    expect(await orderStatus(placed.orderId)).toBe("REFUNDED");
    expect(await stockOf(productId)).toEqual({ stockQuantity: 10, reservedQuantity: 0 });
  });

  it("keeps the order's own refund open while a duplicate charge is returned", async () => {
    const { placed, user } = await paidOrder();
    const [original] = await prisma.payment.findMany({ where: { orderId: placed.orderId } });
    const duplicate = await prisma.payment.create({
      data: { orderId: placed.orderId, provider: "MOCK", amountMinor: placed.totalMinor, providerOrderId: "order_second", providerPaymentId: "pay_second", status: "CAPTURED", capturedAt: new Date() },
    });
    await prisma.refund.create({
      data: { orderId: placed.orderId, paymentId: duplicate.id, amountMinor: placed.totalMinor, reason: "Duplicate payment", idempotencyKey: `auto-duplicate:${duplicate.id}`, providerRefundId: "rfnd_duplicate" },
    });
    vi.spyOn(await getGateway("MOCK"), "refund").mockResolvedValue({ providerRefundId: "rfnd_original", status: "pending" });

    await refundOrder(placed.orderId, { reason: "Changed my mind", restock: true, actorUserId: user.id });
    expect((await prisma.refund.findUniqueOrThrow({ where: { providerRefundId: "rfnd_original" } })).paymentId).toBe(original!.id);

    await sendRefundWebhook("refund.processed", { id: "rfnd_duplicate", payment_id: "pay_second" });
    expect(await orderStatus(placed.orderId)).toBe("REFUND_PENDING");
    await sendRefundWebhook("refund.processed", { id: "rfnd_original", payment_id: original!.providerPaymentId! });
    expect(await orderStatus(placed.orderId)).toBe("REFUNDED");
  });
});
