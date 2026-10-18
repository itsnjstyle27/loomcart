import { prisma } from "@/server/db/client";
import { NotFoundError } from "@/server/errors";
import { findProductCardsByIds, findAvailability } from "@/server/catalog/catalog.repository";
import { recordEvent, type EventSubject } from "@/server/events/event.service";
import type { ProductCard } from "@/shared/types/catalog";

/**
 * WishlistService. Accounts persist server-side; guests keep ids in localStorage (no
 * database writes for anonymous browsing) and those ids are merged here on sign-in.
 * Adds and removes are behavioural signals (strong positive / mild negative).
 */
export async function getWishlistIds(userId: string): Promise<string[]> {
  const rows = await prisma.wishlistItem.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, select: { productId: true }, take: 200 });
  return rows.map((row) => row.productId);
}

export type WishlistEntry = { product: ProductCard; available: boolean };

/** Cards plus live availability; archived products drop out, sold-out ones stay flagged. */
export async function getWishlist(userId: string): Promise<WishlistEntry[]> {
  const ids = await getWishlistIds(userId);
  const [cards, availability] = await Promise.all([findProductCardsByIds(prisma, ids), findAvailability(prisma, ids)]);
  return cards.map((product) => ({ product, available: availability.get(product.id) ?? false }));
}

export async function addToWishlist(userId: string, productId: string, subject: EventSubject): Promise<string[]> {
  const product = await prisma.product.findFirst({ where: { id: productId, status: "ACTIVE" }, select: { id: true } });
  if (!product) throw new NotFoundError("Product");
  const created = await prisma.wishlistItem.createMany({ data: [{ userId, productId }], skipDuplicates: true });
  if (created.count > 0) await recordEvent({ type: "WISHLIST_ADD", subject, productId });
  return getWishlistIds(userId);
}

export async function removeFromWishlist(userId: string, productId: string, subject: EventSubject): Promise<string[]> {
  const removed = await prisma.wishlistItem.deleteMany({ where: { userId, productId } });
  if (removed.count > 0) await recordEvent({ type: "WISHLIST_REMOVE", subject, productId });
  return getWishlistIds(userId);
}

/** Sign-in merge of guest (localStorage) ids. Unknown or archived ids are ignored. */
export async function mergeGuestWishlist(userId: string, productIds: string[], subject: EventSubject): Promise<number> {
  const unique = [...new Set(productIds)].slice(0, 100);
  if (unique.length === 0) return 0;
  const valid = await prisma.product.findMany({ where: { id: { in: unique }, status: "ACTIVE" }, select: { id: true } });
  const existing = new Set(await getWishlistIds(userId));
  const fresh = valid.map((row) => row.id).filter((id) => !existing.has(id));
  if (fresh.length === 0) return 0;
  await prisma.wishlistItem.createMany({ data: fresh.map((productId) => ({ userId, productId })), skipDuplicates: true });
  for (const productId of fresh) await recordEvent({ type: "WISHLIST_ADD", subject, productId, metadata: { source: "guest-merge" } });
  return fresh.length;
}
