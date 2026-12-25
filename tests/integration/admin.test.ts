import { describe, expect, it } from "vitest";
import { prisma } from "@/server/db/client";
import { saveProduct } from "@/server/admin/product-admin.service";
import { setCustomerStatus } from "@/server/admin/customer-admin.service";
import { getDashboard } from "@/server/admin/analytics.service";
import { adjustStock } from "@/server/inventory/inventory.service";
import { authenticate } from "@/server/auth/auth.service";
import { resolveSession } from "@/server/auth/session-store";
import { ConflictError, ValidationError } from "@/server/errors";
import { createCatalog, createUser, TEST_PASSWORD } from "../support/fixtures";

async function productInput() {
  const { brand, categories } = await createCatalog([]);
  return {
    name: "Relaxed Linen Shirt",
    slug: "relaxed-linen-shirt",
    description: "A breezy linen shirt with a relaxed, boxy cut.",
    brandId: brand.id,
    categoryId: categories["t-shirts"]!.id,
    gender: "UNISEX" as const,
    status: "ACTIVE" as const,
    priceMinor: 2_490_00,
    compareAtPriceMinor: 2_990_00,
    material: "100% linen",
    style: "minimal",
    fit: "relaxed",
    tags: ["linen", "summer"],
    careInstructions: "Hand wash",
    images: [{ url: "https://images.unsplash.com/photo-123", alt: "Front", colorName: "Sand" }],
    variants: ["S", "M", "L"].map((size) => ({ colorName: "Sand", colorHex: "#d8c8a8", size, initialStock: 6 })),
  };
}

describe("product administration", () => {
  it("creates the aggregate, records opening stock on the ledger and audits it", async () => {
    const admin = await createUser({ role: "ADMIN" });
    const { id } = await saveProduct(await productInput(), { userId: admin.id });

    const product = await prisma.product.findUniqueOrThrow({ where: { id }, include: { variants: true, images: true } });
    expect(product.variants).toHaveLength(3);
    expect(product.variants.every((variant) => variant.stockQuantity === 6 && variant.colorFamily === "beige" && variant.imageUrl === "https://images.unsplash.com/photo-123")).toBe(true);
    expect(product.searchDocument).toContain("linen");
    expect(product.publishedAt).not.toBeNull();
    expect(await prisma.inventoryTransaction.count({ where: { variant: { productId: id }, type: "RESTOCK", actorUserId: admin.id } })).toBe(3);
    expect(await prisma.auditLog.count({ where: { action: "product.create", entityId: id, actorUserId: admin.id } })).toBe(1);
  });

  it("retires variants omitted from an update instead of deleting them", async () => {
    const admin = await createUser({ role: "ADMIN" });
    const input = await productInput();
    const { id } = await saveProduct(input, { userId: admin.id });
    const variants = await prisma.productVariant.findMany({ where: { productId: id }, orderBy: { sizeSort: "asc" } });

    await saveProduct({ ...input, priceMinor: 2_290_00, variants: variants.slice(0, 2).map((variant) => ({ id: variant.id, colorName: variant.colorName, colorHex: variant.colorHex, size: variant.size })) }, { userId: admin.id }, id);
    const after = await prisma.productVariant.findMany({ where: { productId: id } });
    expect(after).toHaveLength(3);
    expect(after.filter((variant) => !variant.isActive).map((variant) => variant.size)).toEqual(["L"]);
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "product.update", entityId: id } });
    expect(audit.changes).toMatchObject({ priceMinor: { from: 2_490_00, to: 2_290_00 }, variantsRetired: 1 });
  });

  it("rejects a slug that belongs to another product", async () => {
    const admin = await createUser({ role: "ADMIN" });
    const input = await productInput();
    await saveProduct(input, { userId: admin.id });
    await expect(saveProduct({ ...input, variants: input.variants.map((variant) => ({ ...variant, colorName: "Navy" })) }, { userId: admin.id })).rejects.toBeInstanceOf(ValidationError);
  });

  it("will not publish a product with no active variant", async () => {
    const admin = await createUser({ role: "ADMIN" });
    const input = await productInput();
    const retired = { ...input, variants: input.variants.map((variant) => ({ ...variant, isActive: false })) };
    await expect(saveProduct({ ...retired, status: "ACTIVE" }, { userId: admin.id })).rejects.toBeInstanceOf(ValidationError);
    await expect(saveProduct({ ...retired, status: "DRAFT" }, { userId: admin.id })).resolves.toMatchObject({ slug: input.slug });
  });
});

describe("inventory adjustments", () => {
  it("never drops stock below units reserved for open orders, and is idempotent", async () => {
    const admin = await createUser({ role: "ADMIN" });
    const { products } = await createCatalog([{ slug: "tee", stock: 5 }]);
    const variant = products[0]!.variants[0]!;
    await prisma.productVariant.update({ where: { id: variant.id }, data: { reservedQuantity: 3 } });

    await expect(adjustStock({ variantId: variant.id, type: "ADJUSTMENT", delta: -3, reason: "Damaged", actorUserId: admin.id, idempotencyKey: "k1" })).rejects.toBeInstanceOf(ValidationError);
    const first = await adjustStock({ variantId: variant.id, type: "ADJUSTMENT", delta: -2, reason: "Damaged", actorUserId: admin.id, idempotencyKey: "k2" });
    const retry = await adjustStock({ variantId: variant.id, type: "ADJUSTMENT", delta: -2, reason: "Damaged", actorUserId: admin.id, idempotencyKey: "k2" });
    expect(first.stockQuantity).toBe(3);
    expect(retry.stockQuantity).toBe(3);
    expect(await prisma.auditLog.count({ where: { action: "inventory.adjust" } })).toBe(1);
    expect(await prisma.inventoryTransaction.count({ where: { variantId: variant.id, type: "ADJUSTMENT" } })).toBe(1);
  });
});

describe("customer administration", () => {
  it("suspends a customer, signs them out everywhere and audits the reason", async () => {
    const admin = await createUser({ role: "ADMIN" });
    const customer = await createUser({ email: "bad-actor@example.test" });
    const session = await authenticate({ email: "bad-actor@example.test", password: TEST_PASSWORD }, { ip: "198.51.100.1" });

    await setCustomerStatus({ customerId: customer.id, status: "SUSPENDED", reason: "Chargeback abuse", actorUserId: admin.id });
    expect(await resolveSession(session.token)).toBeNull();
    expect(await prisma.session.count({ where: { userId: customer.id } })).toBe(0);
    expect(await prisma.auditLog.findFirst({ where: { action: "customer.suspend", entityId: customer.id } })).toMatchObject({ changes: expect.objectContaining({ reason: "Chargeback abuse", sessionsRevoked: 1 }) });
  });

  it("refuses to suspend staff or the operator themselves", async () => {
    const admin = await createUser({ role: "ADMIN" });
    const other = await createUser({ role: "ADMIN" });
    await expect(setCustomerStatus({ customerId: admin.id, status: "SUSPENDED", reason: "Testing self", actorUserId: admin.id })).rejects.toBeInstanceOf(ConflictError);
    await expect(setCustomerStatus({ customerId: other.id, status: "SUSPENDED", reason: "Testing staff", actorUserId: admin.id })).rejects.toBeInstanceOf(ConflictError);
  });
});

describe("dashboard analytics", () => {
  it("reports paid revenue, net of processed refunds, in the current window", async () => {
    const customer = await createUser();
    const { products } = await createCatalog([{ slug: "tee" }]);
    const variant = products[0]!.variants[0]!;
    const order = (number: string, totalMinor: number, paidAt: Date | null) =>
      prisma.order.create({
        data: {
          orderNumber: number,
          userId: customer.id,
          status: paidAt ? "PAID" : "PENDING_PAYMENT",
          subtotalMinor: totalMinor,
          totalMinor,
          shippingMethodCode: "STANDARD",
          shippingMethodName: "Standard",
          shippingAddress: {},
          customerEmail: customer.email,
          customerName: customer.name,
          checkoutKey: `key-${number}-0000000000`,
          paidAt,
          items: { create: { productId: variant.productId, variantId: variant.id, productName: "tee", productSlug: "tee", brandName: "Test Brand", sku: variant.sku, colorName: "Black", size: "M", unitPriceMinor: totalMinor, quantity: 1, lineSubtotalMinor: totalMinor, lineTotalMinor: totalMinor } },
        },
      });
    const paid = await order("LC-TEST-A", 2_000_00, new Date());
    await order("LC-TEST-B", 3_000_00, new Date());
    await order("LC-TEST-C", 9_999_00, null); // unpaid: not revenue
    await order("LC-TEST-D", 1_000_00, new Date(Date.now() - 40 * 86_400_000)); // previous window
    const payment = await prisma.payment.create({ data: { orderId: paid.id, provider: "MOCK", status: "CAPTURED", amountMinor: 2_000_00, providerOrderId: "order_x" } });
    await prisma.refund.create({ data: { orderId: paid.id, paymentId: payment.id, amountMinor: 500_00, status: "PROCESSED", reason: "Partial", idempotencyKey: "refund-x", processedAt: new Date() } });

    const dashboard = await getDashboard("30d");
    expect(dashboard.kpis.orders.value).toBe(2);
    expect(dashboard.grossMinor).toBe(5_000_00);
    expect(dashboard.kpis.netRevenue.value).toBe(4_500_00);
    expect(dashboard.kpis.aov.value).toBe(2_500_00);
    expect(dashboard.series).toHaveLength(30);
    expect(dashboard.series.reduce((sum, day) => sum + day.revenueMinor, 0)).toBe(5_000_00);
    expect(dashboard.topProducts[0]).toMatchObject({ slug: "tee", units: 2, revenueMinor: 5_000_00 });
  });
});
