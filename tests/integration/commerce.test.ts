import { describe, expect, it } from "vitest";
import { prisma } from "@/server/db/client";
import { addToCart, applyCoupon, getCart, mergeGuestCart } from "@/server/cart/cart.service";
import { placeOrder } from "@/server/checkout/checkout.service";
import { expireStaleReservations } from "@/server/orders/order.service";
import { createPaymentSession, refundOrder, verifyClientPayment } from "@/server/payments/payment.service";
import { processWebhook } from "@/server/payments/webhook.service";
import { getGateway } from "@/server/payments/gateway";
import { submitReview } from "@/server/reviews/review.service";
import type { MockGateway } from "@/server/payments/mock.gateway";
import { InventoryError, PaymentError, UnauthorizedError } from "@/server/errors";
import { checkoutKey, createCatalog, createUser, subjectFor } from "../support/fixtures";

const variantOf = async (productId: string) => prisma.productVariant.findFirstOrThrow({ where: { productId } });

async function userWithCart(productId: string, quantity = 1) {
  const user = await createUser();
  await addToCart({ userId: user.id, guestToken: null }, { productId, size: "M", quantity }, subjectFor(user.id));
  return user;
}

async function checkout(user: Awaited<ReturnType<typeof createUser>>, key = checkoutKey()) {
  return placeOrder(user.id, { addressId: user.addressId, shippingMethod: "STANDARD", checkoutKey: key }, { email: user.email, name: user.name });
}

async function pay(user: Awaited<ReturnType<typeof createUser>>, orderId: string) {
  const session = await createPaymentSession(user.id, orderId);
  const gateway = (await getGateway("MOCK")) as MockGateway;
  const { payment, signature } = await gateway.simulatePayment(session.providerOrderId, "CARD", "success");
  return { session, payment, signature: signature!, gateway };
}

describe("cart", () => {
  it("caps quantity at available stock", async () => {
    const { products } = await createCatalog([{ slug: "scarce-tee", stock: 3 }]);
    const user = await createUser();
    const { cart } = await addToCart({ userId: user.id, guestToken: null }, { productId: products[0]!.id, size: "M", quantity: 10 }, subjectFor(user.id));
    expect(cart.lines[0]?.quantity).toBe(3);
  });

  it("merges a guest bag into the account bag on sign-in", async () => {
    const { products } = await createCatalog([{ slug: "tee", stock: 5 }, { slug: "cargo", category: "cargo-pants", stock: 5 }]);
    const user = await createUser();
    await addToCart({ userId: user.id, guestToken: null }, { productId: products[0]!.id, size: "M", quantity: 2 }, subjectFor(user.id));

    const guest = await addToCart({ userId: null, guestToken: null }, { productId: products[0]!.id, size: "M", quantity: 4 }, subjectFor(null));
    await addToCart({ userId: null, guestToken: guest.guestToken! }, { productId: products[1]!.id, size: "M" }, subjectFor(null));
    await applyCoupon({ userId: null, guestToken: guest.guestToken! }, "welcome10");

    await mergeGuestCart(user.id, guest.guestToken!);
    const merged = await getCart({ userId: user.id, guestToken: null });
    const quantities = Object.fromEntries(merged.lines.map((line) => [line.name, line.quantity]));
    expect(quantities).toEqual({ tee: 5, cargo: 1 }); // 2 + 4 capped at 5 in stock
    expect(merged.coupon?.code).toBe("WELCOME10");
    expect((await getCart({ userId: null, guestToken: guest.guestToken! })).lines).toHaveLength(0);
  });
});

describe("checkout", () => {
  it("prices on the server, snapshots the order and reserves stock", async () => {
    const { products } = await createCatalog([{ slug: "tee", priceMinor: 1_790_00, stock: 10 }]);
    const user = await userWithCart(products[0]!.id, 2);
    await applyCoupon({ userId: user.id, guestToken: null }, "WELCOME10");
    const placed = await checkout(user);

    const order = await prisma.order.findUniqueOrThrow({ where: { id: placed.orderId }, include: { items: true } });
    expect(order.status).toBe("PENDING_PAYMENT");
    expect(order.subtotalMinor).toBe(3_580_00);
    expect(order.discountMinor).toBe(358_00);
    expect(order.shippingMinor).toBe(0);
    expect(order.totalMinor).toBe(3_222_00);
    expect(order.items[0]).toMatchObject({ productName: "tee", sku: "TEE-M", quantity: 2, unitPriceMinor: 1_790_00 });
    expect(await variantOf(products[0]!.id)).toMatchObject({ stockQuantity: 10, reservedQuantity: 2 });
    expect(await prisma.couponRedemption.count({ where: { orderId: order.id, status: "PENDING" } })).toBe(1);
  });

  it("is idempotent for a retried submit with the same checkout key", async () => {
    const { products } = await createCatalog([{ slug: "tee", stock: 10 }]);
    const user = await userWithCart(products[0]!.id);
    const key = checkoutKey();
    const [first, second] = await Promise.all([checkout(user, key), checkout(user, key)]);
    expect(second.orderId).toBe(first.orderId);
    expect(await prisma.order.count()).toBe(1);
    expect((await variantOf(products[0]!.id)).reservedQuantity).toBe(1);
  });

  it("sells the last unit exactly once under concurrent checkouts", async () => {
    const { products } = await createCatalog([{ slug: "last-one", stock: 1 }]);
    const buyers = await Promise.all(Array.from({ length: 5 }, () => userWithCart(products[0]!.id)));
    const results = await Promise.allSettled(buyers.map((buyer) => checkout(buyer)));

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    for (const result of results) if (result.status === "rejected") expect(result.reason).toBeInstanceOf(InventoryError);
    expect(await variantOf(products[0]!.id)).toMatchObject({ stockQuantity: 1, reservedQuantity: 1 });
  });

  it("releases the reservation and the coupon when payment never arrives", async () => {
    const { products } = await createCatalog([{ slug: "tee", stock: 4 }]);
    const user = await userWithCart(products[0]!.id, 2);
    await applyCoupon({ userId: user.id, guestToken: null }, "WELCOME10");
    const placed = await checkout(user);
    await prisma.order.update({ where: { id: placed.orderId }, data: { reservationExpiresAt: new Date(Date.now() - 60_000) } });

    await expireStaleReservations();
    expect((await prisma.order.findUniqueOrThrow({ where: { id: placed.orderId } })).status).toBe("EXPIRED");
    expect((await variantOf(products[0]!.id)).reservedQuantity).toBe(0);
    expect(await prisma.couponRedemption.count({ where: { status: "RELEASED" } })).toBe(1);
    expect((await prisma.coupon.findUniqueOrThrow({ where: { code: "WELCOME10" } })).redemptionCount).toBe(0);
  });
});

describe("payments", () => {
  it("finalises exactly once when the client verify and the webhook race", async () => {
    const { products } = await createCatalog([{ slug: "tee", stock: 10 }]);
    const user = await userWithCart(products[0]!.id, 2);
    const placed = await checkout(user);
    const { session, payment, signature, gateway } = await pay(user, placed.orderId);
    const webhook = gateway.buildWebhook(payment);

    await Promise.all([
      verifyClientPayment(user.id, { orderId: placed.orderId, providerOrderId: session.providerOrderId, providerPaymentId: payment.id, signature }),
      processWebhook("MOCK", webhook.body, webhook.signature, webhook.eventId),
      processWebhook("MOCK", webhook.body, webhook.signature, webhook.eventId), // provider retry
    ]);

    const order = await prisma.order.findUniqueOrThrow({ where: { id: placed.orderId }, include: { payments: { include: { events: true } } } });
    expect(order.status).toBe("PAID");
    expect(order.payments[0]?.status).toBe("CAPTURED");
    expect(order.payments[0]?.events.filter((event) => event.type === "CAPTURED")).toHaveLength(1);
    expect(await variantOf(products[0]!.id)).toMatchObject({ stockQuantity: 8, reservedQuantity: 0 });
    expect(await prisma.inventoryTransaction.count({ where: { orderId: placed.orderId, type: "SALE" } })).toBe(1);
    expect(await prisma.webhookEvent.count()).toBe(1);
    expect(await prisma.cartItem.count({ where: { cart: { userId: user.id } } })).toBe(0);
    expect(await prisma.userEvent.count({ where: { userId: user.id, type: "PURCHASE" } })).toBe(1);
  });

  it("reports a replayed webhook as a duplicate", async () => {
    const { products } = await createCatalog([{ slug: "tee", stock: 10 }]);
    const user = await userWithCart(products[0]!.id);
    const placed = await checkout(user);
    const { payment, gateway } = await pay(user, placed.orderId);
    const webhook = gateway.buildWebhook(payment);
    expect(await processWebhook("MOCK", webhook.body, webhook.signature, webhook.eventId)).toEqual({ status: "processed" });
    expect(await processWebhook("MOCK", webhook.body, webhook.signature, webhook.eventId)).toEqual({ status: "duplicate" });
  });

  it("rejects forged webhooks and signatures replayed from another order", async () => {
    const { products } = await createCatalog([{ slug: "cheap", priceMinor: 500_00, stock: 10 }, { slug: "dear", priceMinor: 9_000_00, stock: 10 }]);
    const user = await createUser();
    await addToCart({ userId: user.id, guestToken: null }, { productId: products[0]!.id, size: "M" }, subjectFor(user.id));
    const cheap = await checkout(user);
    const cheapPayment = await pay(user, cheap.orderId);
    await verifyClientPayment(user.id, { orderId: cheap.orderId, providerOrderId: cheapPayment.session.providerOrderId, providerPaymentId: cheapPayment.payment.id, signature: cheapPayment.signature });

    await addToCart({ userId: user.id, guestToken: null }, { productId: products[1]!.id, size: "M" }, subjectFor(user.id));
    const dear = await checkout(user);
    const dearSession = await createPaymentSession(user.id, dear.orderId);

    await expect(
      verifyClientPayment(user.id, { orderId: dear.orderId, providerOrderId: dearSession.providerOrderId, providerPaymentId: cheapPayment.payment.id, signature: cheapPayment.signature }),
    ).rejects.toBeInstanceOf(PaymentError);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: dear.orderId } })).status).toBe("PENDING_PAYMENT");

    const forged = cheapPayment.gateway.buildWebhook(cheapPayment.payment);
    await expect(processWebhook("MOCK", forged.body.replace('"amount":', '"amount":1,"x":'), forged.signature, "evt_forged")).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it("refunds a paid order and returns unshipped stock", async () => {
    const { products } = await createCatalog([{ slug: "tee", stock: 10 }]);
    const user = await userWithCart(products[0]!.id, 2);
    const placed = await checkout(user);
    const { session, payment, signature } = await pay(user, placed.orderId);
    await verifyClientPayment(user.id, { orderId: placed.orderId, providerOrderId: session.providerOrderId, providerPaymentId: payment.id, signature });

    await refundOrder(placed.orderId, { reason: "Changed my mind", restock: true, actorUserId: user.id });
    const order = await prisma.order.findUniqueOrThrow({ where: { id: placed.orderId }, include: { payments: true, refunds: true } });
    expect(order.status).toBe("REFUNDED");
    expect(order.payments[0]).toMatchObject({ status: "REFUNDED", refundedMinor: order.totalMinor });
    expect(order.refunds[0]?.status).toBe("PROCESSED");
    expect((await variantOf(products[0]!.id)).stockQuantity).toBe(10);
    await expect(refundOrder(placed.orderId, { reason: "Again", restock: false })).rejects.toThrow(/Only paid orders/);
  });
});

describe("reviews", () => {
  it("counts a first review once when it is submitted twice at the same time", async () => {
    const { products } = await createCatalog([{ slug: "tee" }]);
    const user = await createUser();
    const review = { rating: 4, title: "Good tee", body: "Heavy cotton and a true fit." };
    await Promise.all(Array.from({ length: 5 }, () => submitReview(user.id, products[0]!.id, review)));
    expect(await prisma.product.findUniqueOrThrow({ where: { id: products[0]!.id }, select: { ratingSum: true, ratingCount: true } })).toEqual({ ratingSum: 4, ratingCount: 1 });
  });
});
