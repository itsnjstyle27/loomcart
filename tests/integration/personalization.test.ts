import { describe, expect, it } from "vitest";
import { prisma } from "@/server/db/client";
import { getAccountHistory, mergeGuestHistory, recordAccountView } from "@/server/recently-viewed/recently-viewed.service";
import { recordEvent } from "@/server/events/event.service";
import { getProfileState, getProfileSummary, rebuildProfile } from "@/server/personalization/preference.service";
import { getRecommendations } from "@/server/personalization/recommendation.service";
import { recordClick, recordImpressions } from "@/server/personalization/recommendation-tracking.service";
import { addToCart } from "@/server/cart/cart.service";
import { createCatalog, createUser, subjectFor } from "../support/fixtures";

const MINUTE = 60_000;

describe("recently viewed (accounts)", () => {
  it("keeps the latest ten, newest first, without duplicates", async () => {
    const { products } = await createCatalog(Array.from({ length: 12 }, (_, index) => ({ slug: `p-${index}` })));
    const user = await createUser();
    const start = Date.now() - 60 * MINUTE;
    for (const [index, product] of products.entries()) await recordAccountView(user.id, product.id, new Date(start + index * MINUTE));
    const repeat = await recordAccountView(user.id, products[5]!.id, new Date(start + 30 * MINUTE));

    const history = await getAccountHistory(user.id);
    expect(repeat.repeat).toBe(true);
    expect(history).toHaveLength(10);
    expect(history[0]?.productId).toBe(products[5]!.id);
    expect(new Set(history.map((entry) => entry.productId)).size).toBe(10);
    expect(await prisma.recentlyViewedProduct.count({ where: { userId: user.id } })).toBe(10);
  });

  it("merges guest history by view time and ignores unknown products", async () => {
    const { products } = await createCatalog([{ slug: "a" }, { slug: "b" }, { slug: "c" }]);
    const user = await createUser();
    const now = Date.now();
    await recordAccountView(user.id, products[0]!.id, new Date(now - 30 * MINUTE));
    await mergeGuestHistory(user.id, [
      { productId: products[1]!.id, viewedAt: now - 5 * MINUTE },
      { productId: products[0]!.id, viewedAt: now - 1 * MINUTE },
      { productId: "00000000-0000-4000-8000-000000000000", viewedAt: now },
    ]);
    expect((await getAccountHistory(user.id)).map((entry) => entry.productId)).toEqual([products[0]!.id, products[1]!.id]);
  });
});

describe("events → preference profile", () => {
  it("updates the profile incrementally and a full rebuild agrees", async () => {
    const { products } = await createCatalog([
      { slug: "street-tee", style: "streetwear" },
      { slug: "street-cargo", category: "cargo-pants", style: "streetwear" },
      { slug: "slip-dress", category: "dresses", style: "romantic", gender: "WOMEN" },
    ]);
    const user = await createUser();
    const subject = subjectFor(user.id);
    await recordEvent({ type: "PRODUCT_VIEW", subject, productId: products[2]!.id });
    await recordEvent({ type: "PRODUCT_VIEW", subject, productId: products[0]!.id });
    await recordEvent({ type: "WISHLIST_ADD", subject, productId: products[0]!.id, metadata: { colorFamily: "black" } });
    await recordEvent({ type: "CART_ADD", subject, productId: products[1]!.id, metadata: { size: "M", colorFamily: "black" } });

    const summary = await getProfileSummary(user.id);
    expect(summary?.topStyles[0]).toBe("streetwear");
    expect(summary?.topSizes).toContain("M");
    expect(summary?.eventCount).toBe(4);

    const incremental = await getProfileState(user.id);
    const rebuilt = await rebuildProfile(user.id);
    for (const key of ["style:streetwear", "cat:cargo-pants", "cat:dresses"]) {
      expect(rebuilt.weights[key]).toBeCloseTo(incremental.weights[key] ?? 0, 2);
    }
  });
});

describe("recommendations", () => {
  async function shopperWithHistory() {
    const { products } = await createCatalog([
      { slug: "bought-cargo", category: "cargo-pants", style: "streetwear" },
      { slug: "street-hoodie", style: "streetwear", popularity: 2 },
      { slug: "street-tee", style: "streetwear" },
      { slug: "chunky-sneaker", category: "sneakers", style: "streetwear" },
      { slug: "sold-out-sneaker", category: "sneakers", style: "streetwear", stock: 0 },
      { slug: "slip-dress", category: "dresses", style: "romantic", gender: "WOMEN", popularity: 5 },
      { slug: "linen-dress", category: "dresses", style: "minimal", gender: "WOMEN", popularity: 4 },
    ]);
    const bySlug = Object.fromEntries(products.map((product) => [product.slug, product]));
    const user = await createUser();
    const subject = subjectFor(user.id);
    for (const slug of ["street-tee", "bought-cargo", "chunky-sneaker", "street-tee"]) await recordEvent({ type: "PRODUCT_VIEW", subject, productId: bySlug[slug]!.id });
    await recordEvent({ type: "CART_ADD", subject, productId: bySlug["bought-cargo"]!.id, metadata: { size: "M" } });
    await recordEvent({ type: "PURCHASE", subject, productId: bySlug["bought-cargo"]!.id, metadata: { size: "M" } });
    // The purchase exclusion reads paid order lines.
    const variant = bySlug["bought-cargo"]!.variants[0]!;
    await prisma.order.create({
      data: {
        orderNumber: "LC-261009-TEST1",
        userId: user.id,
        status: "PAID",
        subtotalMinor: 1_790_00,
        totalMinor: 1_790_00,
        shippingMethodCode: "STANDARD",
        shippingMethodName: "Standard delivery",
        shippingAddress: {},
        customerEmail: user.email,
        customerName: user.name,
        checkoutKey: "test-checkout-key-0001",
        paidAt: new Date(),
        items: { create: { productId: variant.productId, variantId: variant.id, productName: "bought-cargo", productSlug: "bought-cargo", brandName: "Test Brand", sku: variant.sku, colorName: "Black", size: "M", unitPriceMinor: 1_790_00, quantity: 1, lineSubtotalMinor: 1_790_00, taxRateBps: 500, taxMinor: 85_24, lineTotalMinor: 1_790_00 } },
      },
    });
    return { user, subject, bySlug };
  }

  it("personalises, excludes purchases and sold-out items, and explains each pick", async () => {
    const { subject } = await shopperWithHistory();
    const set = await getRecommendations({ surface: "HOME", subject, limit: 4 });
    const slugs = set.items.map((item) => item.product.slug);

    expect(set.personalized).toBe(true);
    expect(set.algorithmVersion).toBe("content-v1");
    expect(slugs).not.toContain("bought-cargo");
    expect(slugs).not.toContain("sold-out-sneaker");
    expect(["street-hoodie", "street-tee", "chunky-sneaker"]).toContain(slugs[0]);
    for (const item of set.items) expect(item.explanation).toBeTruthy();
    expect(set.items.map((item) => item.position)).toEqual(set.items.map((_, index) => index + 1));
  });

  it("serves popular items to a brand-new visitor", async () => {
    await createCatalog([{ slug: "quiet", popularity: 0.1 }, { slug: "hit", popularity: 9 }, { slug: "solid", popularity: 3 }]);
    const set = await getRecommendations({ surface: "HOME", subject: subjectFor(null), limit: 3 });
    expect(set.personalized).toBe(false);
    expect(set.items[0]?.product.slug).toBe("hit");
  });

  it("only logs impressions and clicks for products that were actually served, and attributes the add to bag", async () => {
    const { user, subject, bySlug } = await shopperWithHistory();
    const set = await getRecommendations({ surface: "HOME", subject, limit: 4 });
    const served = set.items[0]!.product.id;

    expect(await recordImpressions(subject, set.requestId, [...set.items.map((item) => item.product.id), bySlug["slip-dress"]!.id])).toBe(set.items.length);
    expect(await recordImpressions(subjectFor(null, "someone-else"), set.requestId, [served])).toBe(0);
    expect(await recordClick(subject, set.requestId, bySlug["bought-cargo"]!.id)).toBe(false);
    expect(await recordClick(subject, set.requestId, served)).toBe(true);

    await addToCart({ userId: user.id, guestToken: null }, { productId: served, size: "M", recommendationRequestId: set.requestId }, subject);
    const impression = await prisma.recommendationImpression.findUniqueOrThrow({ where: { requestId_productId: { requestId: set.requestId, productId: served } } });
    expect(impression.clickedAt).not.toBeNull();
    expect(impression.addedToCartAt).not.toBeNull();
    expect(impression.algorithmVersion).toBe("content-v1");
    expect(impression.position).toBe(1);
  });
});
