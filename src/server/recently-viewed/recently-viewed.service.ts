import { prisma, transaction, type Db } from "@/server/db/client";
import { mergeHistories, pushView, RECENTLY_VIEWED_LIMIT, type ViewEntry } from "@/server/recently-viewed/history";

/**
 * RecentlyViewedService.
 *
 *  - Accounts: one row per (user, product), upserted on every view so a repeat view moves it
 *    to the front; rows beyond the latest ten are trimmed in the same transaction. Reads are
 *    an index range scan on (userId, viewedAt DESC).
 *  - Guests: the same list in a small cookie (see history.ts), so the homepage can render it
 *    server-side with no database writes for anonymous traffic.
 *  - Sign-in: the guest list is merged into the account by true view time, then cleared.
 *
 * Analytics keep every view separately (UserEvent); this table is only the current list.
 */
export async function recordAccountView(userId: string, productId: string, viewedAt = new Date()): Promise<{ repeat: boolean }> {
  return transaction(async (tx) => {
    const existing = await tx.recentlyViewedProduct.findUnique({ where: { userId_productId: { userId, productId } }, select: { id: true } });
    await tx.recentlyViewedProduct.upsert({
      where: { userId_productId: { userId, productId } },
      create: { userId, productId, viewedAt },
      update: { viewedAt },
    });
    await trim(tx, userId);
    return { repeat: Boolean(existing) };
  });
}

async function trim(db: Db, userId: string) {
  await db.$executeRaw`
    DELETE FROM "RecentlyViewedProduct"
    WHERE "userId" = ${userId}::uuid AND id NOT IN (
      SELECT id FROM "RecentlyViewedProduct" WHERE "userId" = ${userId}::uuid ORDER BY "viewedAt" DESC LIMIT ${RECENTLY_VIEWED_LIMIT}
    )`;
}

export async function getAccountHistory(userId: string): Promise<ViewEntry[]> {
  const rows = await prisma.recentlyViewedProduct.findMany({
    where: { userId },
    orderBy: { viewedAt: "desc" },
    take: RECENTLY_VIEWED_LIMIT,
    select: { productId: true, viewedAt: true },
  });
  return rows.map((row) => ({ productId: row.productId, viewedAt: row.viewedAt.getTime() }));
}

export function recordGuestView(current: ViewEntry[], productId: string, now = Date.now()): ViewEntry[] {
  return pushView(current, productId, now);
}

/** Merge a guest's cookie history into the account (sign-in / registration). */
export async function mergeGuestHistory(userId: string, guest: ViewEntry[]): Promise<void> {
  if (guest.length === 0) return;
  const known = new Set((await prisma.product.findMany({ where: { id: { in: guest.map((entry) => entry.productId) } }, select: { id: true } })).map((row) => row.id));
  const valid = guest.filter((entry) => known.has(entry.productId));
  await transaction(async (tx) => {
    const account = await tx.recentlyViewedProduct.findMany({ where: { userId }, select: { productId: true, viewedAt: true } });
    const merged = mergeHistories(account.map((row) => ({ productId: row.productId, viewedAt: row.viewedAt.getTime() })), valid);
    for (const entry of merged) {
      await tx.recentlyViewedProduct.upsert({
        where: { userId_productId: { userId, productId: entry.productId } },
        create: { userId, productId: entry.productId, viewedAt: new Date(entry.viewedAt) },
        update: { viewedAt: new Date(entry.viewedAt) },
      });
    }
    await trim(tx, userId);
  });
}
