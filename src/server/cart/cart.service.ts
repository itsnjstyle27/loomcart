import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { prisma, transaction, advisoryLock, type Db } from "@/server/db/client";
import { NotFoundError, ValidationError, InventoryError } from "@/server/errors";
import { available, stockLevelFor } from "@/server/catalog/catalog.mappers";
import { findCoupon, getShippingRule } from "@/server/pricing/coupon.service";
import { priceOrder, taxClassForDepartment, type PricingLine } from "@/server/pricing/pricing";
import { recordEvent, type EventSubject } from "@/server/events/event.service";
import { attributeCartAdd } from "@/server/personalization/recommendation-tracking.service";
import { randomToken, sha256Hex } from "@/server/security/crypto";
import { emptyCart, type CartDTO, type CartLineDTO } from "@/shared/types/commerce";
import { unsplashUrl } from "@/shared/images";
import { formatMoney } from "@/shared/money";

/**
 * CartService. Carts live in PostgreSQL for guests and accounts alike, so pricing and stock
 * rules have one implementation. The client never sends a price: every read re-prices from
 * live product/variant rows and re-checks stock, and flags lines whose price moved or whose
 * stock dropped since they were added (stale carts surface as issues, not checkout errors).
 */
export const MAX_LINE_QUANTITY = 10;
export const MAX_CART_LINES = 30;

export type CartOwner = { userId: string | null; guestToken: string | null };

export const addToCartSchema = z
  .object({
    productId: z.uuid(),
    variantId: z.uuid().optional(),
    color: z.string().max(80).optional(),
    size: z.string().max(40).optional(),
    quantity: z.coerce.number().int().min(1).max(MAX_LINE_QUANTITY).default(1),
    recommendationRequestId: z.uuid().optional(),
  })
  .refine((value) => value.variantId || value.size, { message: "Choose a size.", path: ["size"] });

export type AddToCartInput = z.infer<typeof addToCartSchema>;

const cartInclude = {
  items: {
    orderBy: { createdAt: "asc" },
    include: {
      product: {
        select: {
          id: true,
          slug: true,
          name: true,
          status: true,
          priceMinor: true,
          compareAtPriceMinor: true,
          brand: { select: { name: true } },
          category: { select: { slug: true, parent: { select: { slug: true } } } },
          images: { orderBy: { sortOrder: "asc" }, take: 1, select: { url: true, colorName: true } },
        },
      },
      variant: {
        select: {
          id: true,
          sku: true,
          colorName: true,
          colorHex: true,
          size: true,
          priceOverrideMinor: true,
          stockQuantity: true,
          reservedQuantity: true,
          lowStockThreshold: true,
          imageUrl: true,
          isActive: true,
        },
      },
    },
  },
} satisfies Prisma.CartInclude;

export type CartWithItems = Prisma.CartGetPayload<{ include: typeof cartInclude }>;

// ─── Lookup ────────────────────────────────────────────────────────────────────────────────

/** Units held by the shopper's own unpaid order are still theirs to buy: the next checkout releases that order first. */
async function ignoreOwnReservation(db: Db, userId: string, cart: CartWithItems) {
  const held = await db.orderItem.findMany({
    where: { order: { userId, status: "PENDING_PAYMENT" }, variantId: { in: cart.items.map((item) => item.variantId) } },
    select: { variantId: true, quantity: true },
  });
  for (const { variantId, quantity } of held) {
    const item = cart.items.find((candidate) => candidate.variantId === variantId);
    if (item) item.variant.reservedQuantity -= quantity;
  }
}

async function findCart(db: Db, owner: CartOwner): Promise<CartWithItems | null> {
  if (owner.userId) {
    const cart = await db.cart.findFirst({ where: { userId: owner.userId, status: "ACTIVE" }, include: cartInclude });
    if (cart) await ignoreOwnReservation(db, owner.userId, cart);
    return cart;
  }
  if (owner.guestToken) {
    return db.cart.findFirst({ where: { guestTokenHash: sha256Hex(owner.guestToken), status: "ACTIVE", userId: null }, include: cartInclude });
  }
  return null;
}

/** Find or create the owner's active cart. A new guest cart mints a token for the cookie. */
async function ensureCart(db: Db, owner: CartOwner): Promise<{ cartId: string; guestToken?: string }> {
  if (owner.userId) {
    // Serialise find-or-create per user for the rest of this transaction. (Catching a unique
    // violation would not work: Postgres aborts the whole transaction on the failed INSERT.)
    // The partial unique index "one ACTIVE cart per user" remains the backstop.
    await advisoryLock(db, `cart:${owner.userId}`);
  }
  const existing = await findCart(db, owner);
  if (existing) return { cartId: existing.id };
  if (owner.userId) {
    const created = await db.cart.create({ data: { userId: owner.userId }, select: { id: true } });
    return { cartId: created.id };
  }
  const token = randomToken(24);
  const created = await db.cart.create({ data: { guestTokenHash: sha256Hex(token) }, select: { id: true } });
  return { cartId: created.id, guestToken: token };
}

// ─── Read model ────────────────────────────────────────────────────────────────────────────

function toLine(item: CartWithItems["items"][number]): CartLineDTO {
  const { product, variant } = item;
  const availableQuantity = available(variant);
  const unitPriceMinor = variant.priceOverrideMinor ?? product.priceMinor;
  const issue =
    product.status !== "ACTIVE" || !variant.isActive
      ? ("UNAVAILABLE" as const)
      : availableQuantity === 0
        ? ("OUT_OF_STOCK" as const)
        : item.quantity > availableQuantity
          ? ("INSUFFICIENT_STOCK" as const)
          : null;
  const image = variant.imageUrl ?? product.images.find((img) => img.colorName === variant.colorName)?.url ?? product.images[0]?.url ?? null;
  return {
    id: item.id,
    productId: product.id,
    variantId: variant.id,
    slug: product.slug,
    name: product.name,
    brand: product.brand.name,
    imageUrl: image ? unsplashUrl(image) : null,
    colorName: variant.colorName,
    colorHex: variant.colorHex,
    size: variant.size,
    quantity: item.quantity,
    unitPriceMinor,
    compareAtPriceMinor: product.compareAtPriceMinor,
    lineTotalMinor: unitPriceMinor * item.quantity,
    maxQuantity: Math.min(availableQuantity, MAX_LINE_QUANTITY),
    stockLevel: stockLevelFor(availableQuantity, variant.lowStockThreshold),
    issue,
    previousPriceMinor: item.addedPriceMinor !== unitPriceMinor ? item.addedPriceMinor : null,
  };
}

/** Pricing lines for purchasable cart lines (used by the cart view and by checkout). */
export function pricingLinesFor(cart: CartWithItems): PricingLine[] {
  return cart.items.flatMap((item) => {
    const line = toLine(item);
    if (line.issue === "UNAVAILABLE" || line.issue === "OUT_OF_STOCK") return [];
    return [
      {
        key: item.id,
        unitPriceMinor: line.unitPriceMinor,
        quantity: Math.min(item.quantity, line.maxQuantity),
        taxClass: taxClassForDepartment(item.product.category.parent?.slug, item.product.category.slug),
      },
    ];
  });
}

export async function toCartDTO(db: Db, cart: CartWithItems | null, userId: string | null): Promise<CartDTO> {
  if (!cart || cart.items.length === 0) return { ...emptyCart, id: cart?.id ?? null };
  const lines = cart.items.map(toLine);
  const coupon = cart.couponCode ? await findCoupon(db, cart.couponCode, userId) : null;
  const shipping = await getShippingRule(db);
  const priced = priceOrder(pricingLinesFor(cart), { coupon: coupon?.rule ?? null, shipping });
  let couponMessage: string | null = null;
  if (coupon && !coupon.rule) couponMessage = coupon.message;
  else if (priced.coupon && !priced.coupon.applied && coupon?.rule) {
    couponMessage = `Spend ${formatMoney(coupon.rule.minSubtotalMinor)} or more to use this code.`;
  }
  return {
    id: cart.id,
    itemCount: lines.reduce((sum, line) => sum + line.quantity, 0),
    lines,
    totals: {
      subtotalMinor: priced.subtotalMinor,
      discountMinor: priced.discountMinor,
      shippingMinor: priced.shippingMinor,
      taxMinor: priced.taxMinor,
      totalMinor: priced.totalMinor,
      freeShippingThresholdMinor: shipping.freeOverMinor,
      freeShippingRemainingMinor: priced.freeShippingRemainingMinor,
    },
    coupon: cart.couponCode ? { code: cart.couponCode, applied: Boolean(priced.coupon?.applied), message: couponMessage } : null,
    hasIssues: lines.some((line) => line.issue !== null),
  };
}

export async function getCart(owner: CartOwner): Promise<CartDTO> {
  return toCartDTO(prisma, await findCart(prisma, owner), owner.userId);
}

export async function getCartRecord(db: Db, owner: CartOwner) {
  return findCart(db, owner);
}

// ─── Mutations ─────────────────────────────────────────────────────────────────────────────

async function resolveVariant(db: Db, input: AddToCartInput) {
  const where: Prisma.ProductVariantWhereInput = input.variantId
    ? { id: input.variantId, productId: input.productId }
    : { productId: input.productId, size: input.size, ...(input.color ? { colorName: input.color } : {}) };
  const variants = await db.productVariant.findMany({
    where: { ...where, isActive: true, product: { status: "ACTIVE" } },
    select: { id: true, productId: true, colorName: true, colorFamily: true, size: true, priceOverrideMinor: true, stockQuantity: true, reservedQuantity: true, product: { select: { priceMinor: true } } },
  });
  // With no colour given (quick add from a card), prefer a colourway that is in stock.
  const variant = variants.find((candidate) => available(candidate) > 0) ?? variants[0];
  if (!variant) throw new NotFoundError("That size");
  return variant;
}

export type CartMutationResult = { cart: CartDTO; guestToken?: string };

export async function addToCart(owner: CartOwner, rawInput: unknown, subject: EventSubject): Promise<CartMutationResult> {
  const parsed = addToCartSchema.safeParse(rawInput);
  if (!parsed.success) throw ValidationError.fromZod(parsed.error);
  const input = parsed.data;

  const result = await transaction(async (tx) => {
    const variant = await resolveVariant(tx, input);
    const stock = available(variant);
    if (stock <= 0) throw new InventoryError([{ variantId: variant.id, requested: input.quantity, available: 0 }], "That size has just sold out.");

    const { cartId, guestToken } = await ensureCart(tx, owner);
    const lineCount = await tx.cartItem.count({ where: { cartId } });
    const existing = await tx.cartItem.findUnique({ where: { cartId_variantId: { cartId, variantId: variant.id } }, select: { quantity: true } });
    if (!existing && lineCount >= MAX_CART_LINES) throw new ValidationError("Your bag is full. Remove something to add more.");

    const desired = (existing?.quantity ?? 0) + input.quantity;
    const quantity = Math.min(desired, stock, MAX_LINE_QUANTITY);
    const unitPrice = variant.priceOverrideMinor ?? variant.product.priceMinor;
    await tx.cartItem.upsert({
      where: { cartId_variantId: { cartId, variantId: variant.id } },
      create: {
        cartId,
        productId: variant.productId,
        variantId: variant.id,
        quantity,
        addedPriceMinor: unitPrice,
        recommendationRequestId: input.recommendationRequestId ?? null,
      },
      update: { quantity, ...(input.recommendationRequestId ? { recommendationRequestId: input.recommendationRequestId } : {}) },
    });
    await tx.cart.update({ where: { id: cartId }, data: { updatedAt: new Date() } });
    if (input.recommendationRequestId) await attributeCartAdd(tx, input.recommendationRequestId, variant.productId);
    return { cartId, guestToken, variant, capped: quantity < desired };
  });

  await recordEvent({
    type: "CART_ADD",
    subject,
    productId: result.variant.productId,
    metadata: { size: result.variant.size, colorFamily: result.variant.colorFamily, quantity: input.quantity },
  });
  const nextOwner = result.guestToken ? { userId: owner.userId, guestToken: result.guestToken } : owner;
  return { cart: await getCart(nextOwner), guestToken: result.guestToken };
}

/** Ownership is enforced by scoping every item lookup to the owner's cart. */
async function ownedItem(db: Db, owner: CartOwner, itemId: string) {
  const cart = await findCart(db, owner);
  const item = cart?.items.find((candidate) => candidate.id === itemId);
  if (!cart || !item) throw new NotFoundError("Item");
  return { cart, item };
}

export async function updateQuantity(owner: CartOwner, itemId: string, quantity: number): Promise<CartDTO> {
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > MAX_LINE_QUANTITY) throw new ValidationError("Choose a quantity between 1 and 10.");
  await transaction(async (tx) => {
    const { item } = await ownedItem(tx, owner, itemId);
    if (quantity === 0) {
      await tx.cartItem.delete({ where: { id: item.id } });
      return;
    }
    const stock = available(item.variant);
    if (quantity > stock) {
      throw new InventoryError([{ variantId: item.variantId, requested: quantity, available: stock }], stock > 0 ? `Only ${stock} left in this size.` : "This size has sold out.");
    }
    // Acknowledge any price change the shopper has now seen.
    await tx.cartItem.update({ where: { id: item.id }, data: { quantity, addedPriceMinor: item.variant.priceOverrideMinor ?? item.product.priceMinor } });
  });
  return getCart(owner);
}

export async function removeItem(owner: CartOwner, itemId: string, subject: EventSubject): Promise<CartDTO> {
  const removed = await transaction(async (tx) => {
    const { item } = await ownedItem(tx, owner, itemId);
    await tx.cartItem.delete({ where: { id: item.id } });
    return { productId: item.productId, size: item.variant.size };
  });
  await recordEvent({ type: "CART_REMOVE", subject, productId: removed.productId, metadata: { size: removed.size } });
  return getCart(owner);
}

export async function applyCoupon(owner: CartOwner, rawCode: string): Promise<CartDTO> {
  const cart = await findCart(prisma, owner);
  if (!cart || cart.items.length === 0) throw new ValidationError("Add something to your bag first.");
  const coupon = await findCoupon(prisma, rawCode, owner.userId);
  if (!coupon.rule) throw new ValidationError(coupon.message, { code: [coupon.message] });
  await prisma.cart.update({ where: { id: cart.id }, data: { couponCode: coupon.rule.code } });
  return getCart(owner);
}

export async function removeCoupon(owner: CartOwner): Promise<CartDTO> {
  const cart = await findCart(prisma, owner);
  if (cart) await prisma.cart.update({ where: { id: cart.id }, data: { couponCode: null } });
  return getCart(owner);
}

/**
 * Sign-in merge: move guest lines into the account cart (quantities summed, capped by stock
 * and the per-line limit), keep the guest's coupon if the account cart has none, and retire
 * the guest cart. Runs in one transaction so a failure leaves both carts untouched.
 */
export async function mergeGuestCart(userId: string, guestToken: string | null): Promise<void> {
  if (!guestToken) return;
  await transaction(async (tx) => {
    const guest = await findCart(tx, { userId: null, guestToken });
    if (!guest) return;
    if (guest.items.length > 0) {
      const { cartId } = await ensureCart(tx, { userId, guestToken: null });
      for (const item of guest.items) {
        const stock = available(item.variant);
        if (!item.variant.isActive || stock === 0) continue;
        const existing = await tx.cartItem.findUnique({ where: { cartId_variantId: { cartId, variantId: item.variantId } }, select: { quantity: true } });
        const quantity = Math.min((existing?.quantity ?? 0) + item.quantity, stock, MAX_LINE_QUANTITY);
        await tx.cartItem.upsert({
          where: { cartId_variantId: { cartId, variantId: item.variantId } },
          create: { cartId, productId: item.productId, variantId: item.variantId, quantity, addedPriceMinor: item.addedPriceMinor, recommendationRequestId: item.recommendationRequestId },
          update: { quantity },
        });
      }
      if (guest.couponCode) {
        await tx.cart.updateMany({ where: { id: cartId, couponCode: null }, data: { couponCode: guest.couponCode } });
      }
    }
    await tx.cart.update({ where: { id: guest.id }, data: { status: "MERGED" } });
  });
}

export async function cartProductIds(owner: CartOwner): Promise<string[]> {
  const cart = await findCart(prisma, owner);
  return cart ? [...new Set(cart.items.map((item) => item.productId))] : [];
}
