/**
 * Development / CI seed. Idempotent for catalogue data (upserts by slug/sku/code); demo
 * behaviour and orders are created once, the first time the demo customer is created.
 *
 * Demo scenario (spec §54): the demo customer browsed oversized tees, cargo pants and
 * streetwear sneakers, saved a black oversized tee and white sneakers, and bought cargo
 * pants. Their "You might like" should therefore lean streetwear: hoodies, parachute cargos,
 * chunky sneakers, sling bags — with a little discovery mixed in.
 *
 * Refuses to run with NODE_ENV=production.
 */
import "dotenv/config";
import type { Prisma } from "../../src/generated/prisma/client";
import { prisma, transaction } from "../../src/server/db/client";
import { hashPassword } from "../../src/server/auth/password";
import { buildSearchDocument } from "../../src/server/catalog/catalog.mappers";
import { colorFamilyOf } from "../../src/shared/color-family";
import { priceOrder, taxClassForDepartment } from "../../src/server/pricing/pricing";
import * as inventory from "../../src/server/inventory/inventory.service";
import { rebuildProfile } from "../../src/server/personalization/preference.service";
import { recomputePopularity } from "../../src/server/catalog/popularity.service";
import { seededUnit } from "../../src/server/personalization/engine/diversity";
import { brands, categories, collections, departments, products, sizeSets, type SeedProduct } from "./catalog-data";
import { reviewTemplates, reviewerNames } from "./reviews-data";
import { historyCustomers } from "./history-data";

if (process.env.NODE_ENV === "production") {
  console.error("Refusing to seed a production database.");
  process.exit(1);
}

const DAY = 86_400_000;
const now = Date.now();
const daysAgo = (days: number, hours = 12) => new Date(now - days * DAY + (hours - 12) * 3_600_000);

const DEMO_EMAIL = "demo@loomcart.test";
const ADMIN_EMAIL = "admin@loomcart.test";

function code(text: string, length: number) {
  return text
    .replace(/[^A-Za-z0-9 ]/g, "")
    .split(/\s+/)
    .map((word) => word[0] ?? "")
    .join("")
    .toUpperCase()
    .padEnd(length, "X")
    .slice(0, length);
}

function stockFor(sku: string, size: string, profile: SeedProduct["stock"]): number {
  const roll = seededUnit(`stock:${sku}`);
  const edgeSize = ["XS", "XL", "28", "36", "UK 6", "UK 10"].includes(size);
  if (profile === "low") return Math.floor(roll * 4) + (roll > 0.85 ? 0 : 1);
  if (profile === "sparse") return roll < 0.35 ? 0 : Math.floor(roll * 6) + 1;
  if (roll < 0.06) return 0; // a few sold-out sizes to show the UI handles them
  return Math.floor(roll * (edgeSize ? 9 : 26)) + (edgeSize ? 2 : 6);
}

// ─── Catalogue ─────────────────────────────────────────────────────────────────────────────

async function seedCatalog() {
  const brandIds = new Map<string, string>();
  for (const brand of brands) {
    const row = await prisma.brand.upsert({ where: { slug: brand.slug }, create: brand, update: { name: brand.name, description: brand.description } });
    brandIds.set(brand.slug, row.id);
  }

  const categoryRows = new Map<string, { id: string; name: string; parentSlug: string | null }>();
  for (const department of departments) {
    const row = await prisma.category.upsert({
      where: { slug: department.slug },
      create: { slug: department.slug, name: department.name, sortOrder: department.sortOrder, imageUrl: department.image },
      update: { name: department.name, sortOrder: department.sortOrder, imageUrl: department.image },
    });
    categoryRows.set(department.slug, { id: row.id, name: row.name, parentSlug: null });
  }
  for (const category of categories) {
    const parentId = categoryRows.get(category.parent)!.id;
    const row = await prisma.category.upsert({
      where: { slug: category.slug },
      create: { slug: category.slug, name: category.name, parentId, sizeChart: category.sizeChart, sortOrder: category.sortOrder, imageUrl: category.image },
      update: { name: category.name, parentId, sizeChart: category.sizeChart, sortOrder: category.sortOrder, imageUrl: category.image },
    });
    categoryRows.set(category.slug, { id: row.id, name: row.name, parentSlug: category.parent });
  }

  const productIds = new Map<string, string>();
  for (const product of products) {
    const brand = brands.find((item) => item.slug === product.brand)!;
    const category = categoryRows.get(product.category)!;
    const department = category.parentSlug ? categoryRows.get(category.parentSlug)!.name : null;
    const data = {
      name: product.name,
      description: product.description,
      brandId: brandIds.get(product.brand)!,
      categoryId: category.id,
      gender: product.gender,
      status: "ACTIVE" as const,
      priceMinor: product.price * 100,
      compareAtPriceMinor: product.compareAt ? product.compareAt * 100 : null,
      material: product.material,
      style: product.style,
      fit: product.fit ?? null,
      tags: product.tags,
      careInstructions: product.care,
      salesCount: product.salesCount,
      publishedAt: daysAgo(product.publishedDaysAgo),
      searchDocument: buildSearchDocument({
        brand: brand.name,
        category: category.name,
        department,
        colors: product.colors.map((color) => color.name),
        style: product.style,
        fit: product.fit,
        material: product.material,
        tags: product.tags,
        gender: product.gender,
      }),
    };
    const row = await prisma.product.upsert({ where: { slug: product.slug }, create: { slug: product.slug, ...data }, update: data });
    productIds.set(product.slug, row.id);

    await prisma.productImage.deleteMany({ where: { productId: row.id } });
    const images = [
      ...product.colors.flatMap((color) => (color.image ? [{ url: color.image, colorName: color.name, alt: `${product.name} in ${color.name.toLowerCase()}` }] : [])),
      ...(product.extras ?? []).map((url, index) => ({ url, colorName: null, alt: `${product.name}, ${index === 0 ? "styled" : "detail"} view` })),
    ];
    await prisma.productImage.createMany({ data: images.map((image, index) => ({ productId: row.id, sortOrder: index, ...image })) });

    const sizes = sizeSets[product.sizes];
    const productCode = code(product.name, 3);
    const brandCode = code(brand.name, 2);
    for (const color of product.colors) {
      for (const [index, size] of sizes.entries()) {
        const sku = `${brandCode}-${productCode}-${code(color.name, 3)}-${size.replace(/\s+/g, "")}`.toUpperCase();
        const variant = {
          productId: row.id,
          colorName: color.name,
          colorHex: color.hex,
          colorFamily: colorFamilyOf(color.name, color.hex),
          size,
          sizeSort: index + 1,
          imageUrl: color.image ?? null,
          isActive: true,
        };
        const existing = await prisma.productVariant.findUnique({ where: { sku }, select: { id: true } });
        if (existing) {
          await prisma.productVariant.update({ where: { sku }, data: variant });
        } else {
          const stock = stockFor(sku, size, product.stock);
          const created = await prisma.productVariant.create({ data: { sku, ...variant, stockQuantity: stock } });
          if (stock > 0) {
            await prisma.inventoryTransaction.create({
              data: { variantId: created.id, type: "RESTOCK", stockDelta: stock, stockAfter: stock, reservedAfter: 0, reason: "Opening stock", idempotencyKey: `seed:${sku}` },
            });
          }
        }
      }
    }
  }

  for (const [index, collection] of collections.entries()) {
    const row = await prisma.collection.upsert({
      where: { slug: collection.slug },
      create: { slug: collection.slug, title: collection.title, eyebrow: collection.eyebrow, description: collection.description, imageUrl: collection.image, isFeatured: true, sortOrder: index },
      update: { title: collection.title, eyebrow: collection.eyebrow, description: collection.description, imageUrl: collection.image, isFeatured: true, sortOrder: index },
    });
    await prisma.collectionProduct.deleteMany({ where: { collectionId: row.id } });
    await prisma.collectionProduct.createMany({
      data: collection.products.map((slug, position) => ({ collectionId: row.id, productId: productIds.get(slug)!, position })),
    });
  }

  await prisma.shippingMethod.upsert({
    where: { code: "STANDARD" },
    create: { code: "STANDARD", name: "Standard delivery", description: "Tracked, delivered in 3–6 working days", priceMinor: 99_00, freeOverMinor: 2_999_00, minDays: 3, maxDays: 6, sortOrder: 1 },
    update: { priceMinor: 99_00, freeOverMinor: 2_999_00 },
  });
  await prisma.shippingMethod.upsert({
    where: { code: "EXPRESS" },
    create: { code: "EXPRESS", name: "Express delivery", description: "Priority dispatch, delivered in 1–2 working days", priceMinor: 249_00, freeOverMinor: null, minDays: 1, maxDays: 2, sortOrder: 2 },
    update: { priceMinor: 249_00 },
  });

  const coupons: Prisma.CouponCreateInput[] = [
    { code: "WELCOME10", description: "10% off your first order over ₹1,999 (up to ₹1,000)", type: "PERCENTAGE", value: 10, maxDiscountMinor: 1_000_00, minSubtotalMinor: 1_999_00, perUserLimit: 1 },
    { code: "FLAT500", description: "₹500 off orders over ₹4,999", type: "FIXED_AMOUNT", value: 500_00, minSubtotalMinor: 4_999_00, perUserLimit: 3 },
    { code: "FREESHIP", description: "Free express-eligible shipping on any order", type: "FREE_SHIPPING", value: 0, minSubtotalMinor: 0, perUserLimit: 5 },
    { code: "LIMITED25", description: "25% off, limited to the first 3 orders", type: "PERCENTAGE", value: 25, maxDiscountMinor: 2_500_00, minSubtotalMinor: 0, usageLimit: 3, perUserLimit: 1 },
  ];
  for (const coupon of coupons) {
    await prisma.coupon.upsert({ where: { code: coupon.code }, create: coupon, update: { description: coupon.description } });
  }

  return { productIds, categoryRows };
}

// ─── People ────────────────────────────────────────────────────────────────────────────────

async function seedUsers() {
  const customerPassword = process.env.SEED_CUSTOMER_PASSWORD || "loomcart-demo-customer";
  const adminPassword = process.env.SEED_ADMIN_PASSWORD || "loomcart-demo-admin";
  await prisma.user.upsert({
    where: { email: ADMIN_EMAIL },
    create: { email: ADMIN_EMAIL, name: "Store Admin", role: "ADMIN", passwordHash: await hashPassword(adminPassword), emailVerifiedAt: new Date() },
    update: { role: "ADMIN" },
  });
  const existingDemo = await prisma.user.findUnique({ where: { email: DEMO_EMAIL }, select: { id: true } });
  const demo =
    existingDemo ??
    (await prisma.user.create({
      data: {
        email: DEMO_EMAIL,
        name: "Aarav Mehta",
        passwordHash: await hashPassword(customerPassword),
        emailVerifiedAt: daysAgo(60),
        createdAt: daysAgo(60),
        addresses: {
          create: [
            { label: "Home", fullName: "Aarav Mehta", phone: "9876543210", line1: "42, 3rd Cross, Indiranagar 2nd Stage", line2: "Flat 4B, Palm Grove", landmark: "Near CMH Road metro", city: "Bengaluru", state: "Karnataka", postalCode: "560038", isDefault: true },
            { label: "Work", fullName: "Aarav Mehta", phone: "9876543210", line1: "WeWork Galaxy, 43 Residency Road", line2: "Floor 6", city: "Bengaluru", state: "Karnataka", postalCode: "560025" },
          ],
        },
      },
      select: { id: true },
    }));

  const reviewers: string[] = [];
  for (const [index, name] of reviewerNames.entries()) {
    const email = `reviewer${index + 1}@loomcart.test`;
    const row = await prisma.user.upsert({
      where: { email },
      // Random, undisclosed password: these accounts exist only to author seed reviews.
      create: { email, name, passwordHash: await hashPassword(crypto.randomUUID()), emailVerifiedAt: daysAgo(120), createdAt: daysAgo(150 - index * 7) },
      update: {},
    });
    reviewers.push(row.id);
  }
  return { demoId: demo.id, demoIsNew: !existingDemo, reviewers };
}

async function seedReviews(productIds: Map<string, string>, reviewers: string[]) {
  for (const product of products) {
    const productId = productIds.get(product.slug)!;
    const count = Math.floor(seededUnit(`reviews:${product.slug}`) * 5) + (product.salesCount > 200 ? 3 : 1);
    for (let index = 0; index < Math.min(count, reviewers.length); index += 1) {
      const userId = reviewers[(index + Math.floor(seededUnit(product.slug) * reviewers.length)) % reviewers.length]!;
      const roll = seededUnit(`rating:${product.slug}:${index}`);
      const rating = roll < 0.55 ? 5 : roll < 0.85 ? 4 : roll < 0.95 ? 3 : 2;
      const template = reviewTemplates[Math.floor(seededUnit(`tpl:${product.slug}:${index}`) * reviewTemplates.length)]!;
      const fit = product.sizes === "ONE" ? null : (["true", "true", "true", "small", "large"] as const)[Math.floor(roll * 5)]!;
      await prisma.review.upsert({
        where: { productId_userId: { productId, userId } },
        create: {
          productId,
          userId,
          rating,
          title: template.title(rating),
          body: template.body(product.name.toLowerCase()),
          fitFeedback: fit,
          isVerifiedPurchase: roll > 0.25,
          createdAt: daysAgo(Math.floor(roll * 90) + 2),
        },
        update: {},
      });
    }
    const aggregate = await prisma.review.aggregate({ where: { productId, status: "PUBLISHED" }, _sum: { rating: true }, _count: { _all: true } });
    await prisma.product.update({ where: { id: productId }, data: { ratingSum: aggregate._sum.rating ?? 0, ratingCount: aggregate._count._all } });
  }
}

// ─── Behaviour ─────────────────────────────────────────────────────────────────────────────

/** Anonymous shoppers whose aggregate demand makes "trending" meaningful. */
async function seedBackgroundDemand(productIds: Map<string, string>) {
  if ((await prisma.userEvent.count({ where: { sessionId: { startsWith: "seed-shopper-" } } })) > 0) return;
  const events: Prisma.UserEventCreateManyInput[] = [];
  for (const product of products) {
    const productId = productIds.get(product.slug)!;
    const views = Math.round(product.salesCount / 6 + seededUnit(`views:${product.slug}`) * 25);
    for (let index = 0; index < views; index += 1) {
      const session = `seed-shopper-${Math.floor(seededUnit(`s:${product.slug}:${index}`) * 400)}`;
      const age = seededUnit(`age:${product.slug}:${index}`) * Math.min(28, product.publishedDaysAgo);
      const occurredAt = new Date(now - age * DAY);
      events.push({ type: "PRODUCT_VIEW", sessionId: session, productId, occurredAt });
      const intent = seededUnit(`intent:${product.slug}:${index}`);
      if (intent > 0.82) events.push({ type: "CART_ADD", sessionId: session, productId, occurredAt: new Date(occurredAt.getTime() + 60_000) });
      if (intent > 0.9) events.push({ type: "WISHLIST_ADD", sessionId: session, productId, occurredAt: new Date(occurredAt.getTime() + 30_000) });
      if (intent > 0.95) events.push({ type: "PURCHASE", sessionId: session, productId, occurredAt: new Date(occurredAt.getTime() + 600_000) });
    }
  }
  for (let start = 0; start < events.length; start += 1_000) {
    await prisma.userEvent.createMany({ data: events.slice(start, start + 1_000) });
  }
  console.log(`  background demand: ${events.length} events`);
}

async function placeHistoricOrder(
  userId: string,
  lines: { slug: string; color: string; size: string; quantity: number }[],
  input: { daysAgo: number; hours?: number; status: "PAID" | "PROCESSING" | "SHIPPED" | "DELIVERED"; method: "CARD" | "UPI"; orderNumber: string },
) {
  const address = await prisma.address.findFirstOrThrow({ where: { userId, isDefault: true } });
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true, name: true } });
  const variants = await Promise.all(
    lines.map((line) =>
      prisma.productVariant.findFirstOrThrow({
        where: { product: { slug: line.slug }, colorName: line.color, size: line.size },
        include: { product: { include: { brand: true, category: { include: { parent: true } }, images: { orderBy: { sortOrder: "asc" }, take: 1 } } } },
      }),
    ),
  );
  const shipping = await prisma.shippingMethod.findUniqueOrThrow({ where: { code: "STANDARD" } });
  const priced = priceOrder(
    variants.map((variant, index) => ({
      key: variant.id,
      unitPriceMinor: variant.priceOverrideMinor ?? variant.product.priceMinor,
      quantity: lines[index]!.quantity,
      taxClass: taxClassForDepartment(variant.product.category.parent?.slug, variant.product.category.slug),
    })),
    { shipping: { code: shipping.code, name: shipping.name, priceMinor: shipping.priceMinor, freeOverMinor: shipping.freeOverMinor } },
  );
  const placedAt = daysAgo(input.daysAgo, input.hours ?? 11);

  return transaction(async (tx) => {
    const order = await tx.order.create({
      data: {
        orderNumber: input.orderNumber,
        userId,
        status: "PENDING_PAYMENT",
        subtotalMinor: priced.subtotalMinor,
        discountMinor: priced.discountMinor,
        shippingMinor: priced.shippingMinor,
        taxMinor: priced.taxMinor,
        totalMinor: priced.totalMinor,
        shippingMethodCode: shipping.code,
        shippingMethodName: shipping.name,
        shippingAddress: { fullName: address.fullName, phone: address.phone, line1: address.line1, line2: address.line2, landmark: address.landmark, city: address.city, state: address.state, postalCode: address.postalCode, countryCode: address.countryCode },
        customerEmail: user.email,
        customerName: user.name,
        checkoutKey: `seed-${input.orderNumber}`,
        createdAt: placedAt,
        items: {
          create: priced.lines.map((line) => {
            const variant = variants.find((item) => item.id === line.key)!;
            return {
              productId: variant.productId,
              variantId: variant.id,
              productName: variant.product.name,
              productSlug: variant.product.slug,
              brandName: variant.product.brand.name,
              sku: variant.sku,
              colorName: variant.colorName,
              size: variant.size,
              imageUrl: variant.imageUrl ?? variant.product.images[0]?.url ?? null,
              unitPriceMinor: line.unitPriceMinor,
              quantity: line.quantity,
              lineSubtotalMinor: line.subtotalMinor,
              discountMinor: line.discountMinor,
              taxRateBps: line.taxRateBps,
              taxMinor: line.taxMinor,
              lineTotalMinor: line.totalMinor,
            };
          }),
        },
      },
      include: { items: true },
    });
    // Real inventory path: reserve, then convert to a sale.
    const stockLines = order.items.map((item) => ({ variantId: item.variantId, quantity: item.quantity }));
    await inventory.reserve(tx, order.id, stockLines);
    await inventory.commitSale(tx, order.id, stockLines);
    const paidAt = new Date(placedAt.getTime() + 90_000);
    await tx.payment.create({
      data: {
        orderId: order.id,
        provider: "MOCK",
        status: "CAPTURED",
        method: input.method,
        instrumentLabel: input.method === "CARD" ? "Visa •••• 1111" : "UPI",
        amountMinor: order.totalMinor,
        providerOrderId: `order_seed_${input.orderNumber}`,
        providerPaymentId: `pay_seed_${input.orderNumber}`,
        capturedAt: paidAt,
        createdAt: placedAt,
      },
    });
    const timeline: { from: Prisma.OrderEventCreateManyInput["fromStatus"]; to: Prisma.OrderEventCreateManyInput["toStatus"]; at: Date; note: string }[] = [
      { from: null, to: "PENDING_PAYMENT", at: placedAt, note: "Order placed, awaiting payment" },
      { from: "PENDING_PAYMENT", to: "PAID", at: paidAt, note: `Payment received (${input.method === "CARD" ? "Visa •••• 1111" : "UPI"})` },
    ];
    const update: Prisma.OrderUpdateInput = { status: input.status, paidAt };
    if (input.status === "PROCESSING") {
      timeline.push({ from: "PAID", to: "PROCESSING", at: new Date(placedAt.getTime() + 6 * 3_600_000), note: "Picking and packing" });
    }
    if (input.status === "SHIPPED" || input.status === "DELIVERED") {
      const shippedAt = new Date(placedAt.getTime() + DAY);
      timeline.push({ from: "PAID", to: "SHIPPED", at: shippedAt, note: "Shipped via Delhivery" });
      Object.assign(update, { shippedAt, trackingCarrier: "Delhivery", trackingNumber: `DLV${input.orderNumber.replace(/\D/g, "")}` });
    }
    if (input.status === "DELIVERED") {
      const deliveredAt = new Date(placedAt.getTime() + 4 * DAY);
      timeline.push({ from: "SHIPPED", to: "DELIVERED", at: deliveredAt, note: "Delivered" });
      Object.assign(update, { deliveredAt });
    }
    await tx.order.update({ where: { id: order.id }, data: update });
    await tx.orderEvent.createMany({ data: timeline.map((event) => ({ orderId: order.id, fromStatus: event.from, toStatus: event.to, note: event.note, createdAt: event.at })) });
    return order;
  });
}

async function seedDemoBehaviour(demoId: string, productIds: Map<string, string>, categoryRows: Map<string, { id: string }>) {
  const id = (slug: string) => productIds.get(slug)!;
  const sessionId = "seed-demo-device";
  type Step = { type: Prisma.UserEventCreateManyInput["type"]; day: number; slug?: string; category?: string; metadata?: Record<string, string | number | boolean> };
  const steps: Step[] = [
    { type: "SEARCH", day: 9.5, metadata: { query: "oversized tee" } },
    { type: "CATEGORY_VIEW", day: 9.4, category: "t-shirts" },
    { type: "PRODUCT_VIEW", day: 9.3, slug: "boxy-heavyweight-tee", metadata: { repeat: false } },
    { type: "PRODUCT_VIEW", day: 9.2, slug: "oversized-washed-tee", metadata: { repeat: false } },
    { type: "PRODUCT_VIEW", day: 8.1, slug: "script-graphic-tee", metadata: { repeat: false } },
    { type: "SEARCH", day: 7.4, metadata: { query: "cargo pants" } },
    { type: "CATEGORY_VIEW", day: 7.35, category: "cargo-pants" },
    { type: "PRODUCT_VIEW", day: 7.3, slug: "utility-cargo-pants", metadata: { repeat: false, engaged: true, dwellMs: 64_000 } },
    { type: "PRODUCT_VIEW", day: 7.2, slug: "parachute-cargo-pants", metadata: { repeat: false } },
    { type: "PRODUCT_VIEW", day: 6.2, slug: "boxy-heavyweight-tee", metadata: { repeat: true } },
    { type: "WISHLIST_ADD", day: 6.1, slug: "boxy-heavyweight-tee", metadata: { colorFamily: "black" } },
    { type: "CATEGORY_VIEW", day: 5.4, category: "sneakers" },
    { type: "PRODUCT_VIEW", day: 5.3, slug: "court-leather-sneaker", metadata: { repeat: false } },
    { type: "PRODUCT_VIEW", day: 5.2, slug: "chunky-trail-sneaker", metadata: { repeat: false } },
    { type: "WISHLIST_ADD", day: 5.1, slug: "court-leather-sneaker", metadata: { colorFamily: "white" } },
    { type: "PRODUCT_VIEW", day: 4.4, slug: "utility-cargo-pants", metadata: { repeat: true } },
    { type: "CART_ADD", day: 4.35, slug: "utility-cargo-pants", metadata: { size: "32", colorFamily: "green", quantity: 1 } },
    { type: "PURCHASE", day: 4.3, slug: "utility-cargo-pants" },
    { type: "PRODUCT_VIEW", day: 3.2, slug: "varsity-bomber-jacket", metadata: { repeat: false } },
    { type: "CART_ADD", day: 3.15, slug: "varsity-bomber-jacket", metadata: { size: "M", colorFamily: "brown", quantity: 1 } },
    { type: "CART_REMOVE", day: 3.1, slug: "varsity-bomber-jacket", metadata: { size: "M" } },
    { type: "PRODUCT_VIEW", day: 2.2, slug: "canvas-high-top", metadata: { repeat: false } },
    { type: "PRODUCT_VIEW", day: 2.1, slug: "boxy-heavyweight-tee", metadata: { repeat: true } },
    { type: "PRODUCT_VIEW", day: 1.2, slug: "heavyweight-pullover-hoodie", metadata: { repeat: false } },
    { type: "CART_ADD", day: 1.1, slug: "heavyweight-pullover-hoodie", metadata: { size: "M", colorFamily: "black", quantity: 1 } },
  ];

  const productMeta = await prisma.product.findMany({ where: { id: { in: [...productIds.values()] } }, select: { id: true, categoryId: true, brandId: true } });
  const metaById = new Map(productMeta.map((row) => [row.id, row]));
  await prisma.userEvent.createMany({
    data: steps.map((step) => {
      const productId = step.slug ? id(step.slug) : null;
      const meta = productId ? metaById.get(productId) : undefined;
      return {
        type: step.type,
        userId: demoId,
        sessionId,
        productId,
        categoryId: meta?.categoryId ?? (step.category ? categoryRows.get(step.category)!.id : null),
        brandId: meta?.brandId ?? null,
        metadata: step.metadata,
        occurredAt: daysAgo(step.day),
      };
    }),
  });

  // Current list state that the events above describe.
  await prisma.wishlistItem.createMany({
    data: [
      { userId: demoId, productId: id("boxy-heavyweight-tee"), createdAt: daysAgo(6.1) },
      { userId: demoId, productId: id("court-leather-sneaker"), createdAt: daysAgo(5.1) },
    ],
    skipDuplicates: true,
  });
  const views = steps.filter((step) => step.type === "PRODUCT_VIEW");
  const latest = new Map<string, Date>();
  for (const view of views) latest.set(id(view.slug!), daysAgo(view.day));
  await prisma.recentlyViewedProduct.createMany({ data: [...latest.entries()].slice(-10).map(([productId, viewedAt]) => ({ userId: demoId, productId, viewedAt })), skipDuplicates: true });

  const hoodie = await prisma.productVariant.findFirstOrThrow({ where: { product: { slug: "heavyweight-pullover-hoodie" }, colorName: "Black", size: "M" } });
  await prisma.cart.create({
    data: {
      userId: demoId,
      items: { create: { productId: hoodie.productId, variantId: hoodie.id, quantity: 1, addedPriceMinor: 3_290_00, createdAt: daysAgo(1.1) } },
    },
  });

  // Orders: an older delivered one and the cargo-pants purchase from the scenario.
  await placeHistoricOrder(demoId, [
    { slug: "essential-crew-tee", color: "White", size: "M", quantity: 2 },
    { slug: "oxford-button-down-shirt", color: "Light Blue", size: "M", quantity: 1 },
  ], { daysAgo: 38, status: "DELIVERED", method: "CARD", orderNumber: "LC-260901-DEMO1" });
  await placeHistoricOrder(demoId, [{ slug: "utility-cargo-pants", color: "Olive", size: "32", quantity: 1 }], {
    daysAgo: 4.3,
    status: "PAID",
    method: "UPI",
    orderNumber: "LC-261005-DEMO2",
  });

  await rebuildProfile(demoId);
}

/** Synthetic recommendation funnel history so the analytics pages have shape on day one. */
/**
 * Ninety days of store history for the admin dashboard: shoppers who joined over the period
 * and ordered at a gently rising rate (busier at weekends). Every order goes through the real
 * pricing engine and the inventory reserve → sale path, so stock, the ledger and the reports
 * all agree. Created once.
 */
async function seedOrderHistory() {
  if ((await prisma.order.count({ where: { orderNumber: { contains: "-H" } } })) > 0) return;
  const shoppers: { id: string; joinedDaysAgo: number; index: number }[] = [];
  for (const [index, customer] of historyCustomers.entries()) {
    const email = `shopper${index + 1}@loomcart.test`;
    const joinedDaysAgo = Math.round(3 + seededUnit(`join:${email}`) * 86);
    const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    const user =
      existing ??
      (await prisma.user.create({
        data: {
          email,
          name: customer.name,
          // Random, undisclosed password: these accounts exist only to own seed orders.
          passwordHash: await hashPassword(crypto.randomUUID()),
          emailVerifiedAt: daysAgo(joinedDaysAgo),
          lastLoginAt: daysAgo(Math.floor(joinedDaysAgo * seededUnit(`login:${email}`))),
          createdAt: daysAgo(joinedDaysAgo),
          addresses: {
            create: {
              label: "Home",
              fullName: customer.name,
              phone: `9${String(812_345_670 + index * 7_919).slice(0, 9)}`,
              line1: `${12 + index * 3}, ${customer.street}`,
              city: customer.city,
              state: customer.state,
              postalCode: customer.postalCode,
              isDefault: true,
            },
          },
        },
        select: { id: true },
      }));
    shoppers.push({ id: user.id, joinedDaysAgo, index });
  }

  const catalog = await prisma.product.findMany({
    where: { status: "ACTIVE" },
    select: { id: true, slug: true, salesCount: true, variants: { where: { isActive: true }, select: { colorName: true, size: true, stockQuantity: true, reservedQuantity: true } } },
  });
  const stockKey = (slug: string, color: string, size: string) => `${slug}|${color}|${size}`;
  const stock = new Map(catalog.flatMap((product) => product.variants.map((variant) => [stockKey(product.slug, variant.colorName, variant.size), variant.stockQuantity - variant.reservedQuantity] as const)));
  const weights = catalog.map((product) => product.salesCount + 40);
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  const pickProduct = (roll: number) => {
    let point = roll * totalWeight;
    for (const [index, weight] of weights.entries()) {
      if (point < weight) return catalog[index]!;
      point -= weight;
    }
    return catalog[catalog.length - 1]!;
  };

  const events: Prisma.UserEventCreateManyInput[] = [];
  let placed = 0;
  for (let day = 89; day >= 0; day -= 1) {
    const weekend = [0, 6].includes(new Date(now - day * DAY).getUTCDay());
    const expected = 0.5 + ((89 - day) / 89) * 1.6 + (weekend ? 0.7 : 0);
    const count = Math.floor(expected + seededUnit(`orders:${day}`));
    for (let slot = 0; slot < count; slot += 1) {
      const key = `${day}:${slot}`;
      const eligible = shoppers.filter((shopper) => shopper.joinedDaysAgo >= day);
      if (eligible.length === 0) continue;
      const shopper = eligible[Math.floor(seededUnit(`who:${key}`) * eligible.length)]!;
      const lineCount = 1 + (seededUnit(`lines:${key}`) < 0.35 ? 1 : 0) + (seededUnit(`lines2:${key}`) < 0.1 ? 1 : 0);
      const lines: { slug: string; color: string; size: string; quantity: number; productId: string }[] = [];
      for (let attempt = 0; attempt < lineCount * 3 && lines.length < lineCount; attempt += 1) {
        const product = pickProduct(seededUnit(`product:${key}:${attempt}`));
        if (lines.some((line) => line.slug === product.slug)) continue;
        const options = product.variants.filter((variant) => (stock.get(stockKey(product.slug, variant.colorName, variant.size)) ?? 0) > 1);
        if (options.length === 0) continue;
        const variant = options[Math.floor(seededUnit(`variant:${key}:${attempt}`) * options.length)]!;
        const keyFor = stockKey(product.slug, variant.colorName, variant.size);
        stock.set(keyFor, (stock.get(keyFor) ?? 0) - 1);
        lines.push({ slug: product.slug, color: variant.colorName, size: variant.size, quantity: 1, productId: product.id });
      }
      if (lines.length === 0) continue;
      const status = day >= 7 ? "DELIVERED" : day >= 3 ? "SHIPPED" : day >= 1 ? "PROCESSING" : "PAID";
      // Store hours, but never in the future: today's orders land in the hours before the seed runs.
      const hours = day === 0 ? 11 - Math.floor(seededUnit(`hour:${key}`) * 8) : 9 + Math.floor(seededUnit(`hour:${key}`) * 13);
      const placedAt = daysAgo(day, hours);
      const stamp = placedAt.toISOString().slice(2, 10).replaceAll("-", "");
      placed += 1;
      await placeHistoricOrder(shopper.id, lines, { daysAgo: day, hours, status, method: seededUnit(`method:${key}`) < 0.55 ? "UPI" : "CARD", orderNumber: `LC-${stamp}-H${String(placed).padStart(4, "0")}` });
      const sessionId = `seed-history-${shopper.index}`;
      for (const line of lines) {
        events.push(
          { type: "PRODUCT_VIEW", userId: shopper.id, sessionId, productId: line.productId, occurredAt: new Date(placedAt.getTime() - 40 * 60_000) },
          { type: "CART_ADD", userId: shopper.id, sessionId, productId: line.productId, occurredAt: new Date(placedAt.getTime() - 15 * 60_000), metadata: { size: line.size } },
          { type: "PURCHASE", userId: shopper.id, sessionId, productId: line.productId, occurredAt: new Date(placedAt.getTime() + 90_000) },
        );
      }
    }
  }
  if (events.length) await prisma.userEvent.createMany({ data: events });
  for (const shopper of shoppers) await rebuildProfile(shopper.id);
  console.log(`  order history: ${placed} orders from ${shoppers.length} shoppers over 90 days`);
}

async function seedRecommendationAnalytics(productIds: Map<string, string>) {
  if ((await prisma.recommendationImpression.count()) > 0) return;
  const ids = [...productIds.values()];
  const reasons = ["PREFERRED_STYLE", "PREFERRED_CATEGORY", "BASED_ON_WISHLIST", "SIMILAR_TO_VIEWED_PRODUCT", "COMPLETES_PURCHASE", "DISCOVERY", "TRENDING"] as const;
  const rows: Prisma.RecommendationImpressionCreateManyInput[] = [];
  for (let request = 0; request < 320; request += 1) {
    const version = seededUnit(`v:${request}`) < 0.8 ? "content-v1" : "popularity-v1";
    const surface = seededUnit(`surface:${request}`) < 0.7 ? "HOME" : "PRODUCT";
    const requestId = crypto.randomUUID();
    const createdAt = new Date(now - seededUnit(`t:${request}`) * 14 * DAY);
    const sessionId = `seed-shopper-${Math.floor(seededUnit(`rs:${request}`) * 400)}`;
    const used = new Set<string>();
    for (let position = 1; position <= 8; position += 1) {
      const productId = ids[Math.floor(seededUnit(`p:${request}:${position}`) * ids.length)]!;
      if (used.has(productId)) continue;
      used.add(productId);
      const roll = seededUnit(`c:${request}:${position}`);
      const ctr = (version === "content-v1" ? 0.085 : 0.045) * (1.4 - position * 0.08);
      const clicked = roll < ctr;
      const carted = clicked && seededUnit(`a:${request}:${position}`) < 0.32;
      const bought = carted && seededUnit(`b:${request}:${position}`) < 0.45;
      const reason = version === "popularity-v1" ? "TRENDING" : reasons[Math.floor(seededUnit(`r:${request}:${position}`) * (reasons.length - 1))]!;
      rows.push({
        requestId,
        surface,
        sessionId,
        productId,
        position,
        algorithmVersion: version,
        reason,
        score: Math.round((1 - position * 0.07) * 1000) / 1000,
        createdAt,
        clickedAt: clicked ? new Date(createdAt.getTime() + 20_000) : null,
        addedToCartAt: carted ? new Date(createdAt.getTime() + 120_000) : null,
        purchasedAt: bought ? new Date(createdAt.getTime() + 900_000) : null,
        revenueMinor: bought ? Math.round(1_500_00 + seededUnit(`rev:${request}:${position}`) * 4_000_00) : 0,
      });
    }
  }
  await prisma.recommendationImpression.createMany({ data: rows });
  console.log(`  recommendation analytics: ${rows.length} impressions`);
}

async function main() {
  const started = Date.now();
  console.log("Seeding LoomCart…");
  const { productIds, categoryRows } = await seedCatalog();
  console.log(`  catalogue: ${products.length} products, ${await prisma.productVariant.count()} variants`);
  const { demoId, demoIsNew, reviewers } = await seedUsers();
  await seedReviews(productIds, reviewers);
  await seedBackgroundDemand(productIds);
  if (demoIsNew) {
    await seedDemoBehaviour(demoId, productIds, categoryRows);
    console.log("  demo customer: browsing history, wishlist, cart and two orders");
  }
  await seedOrderHistory();
  await seedRecommendationAnalytics(productIds);
  await recomputePopularity();
  console.log(`Done in ${((Date.now() - started) / 1000).toFixed(1)}s.`);
  console.log(`  Customer: ${DEMO_EMAIL}   Admin: ${ADMIN_EMAIL}   (passwords: SEED_*_PASSWORD in .env)`);
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error: unknown) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
