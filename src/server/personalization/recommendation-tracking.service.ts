import type { RecommendationReason, RecommendationSurface } from "@/generated/prisma/enums";
import { prisma, type Db } from "@/server/db/client";
import { readServedSet, type ServedSet } from "@/server/personalization/recommendation-cache";
import { recordEvent, type EventSubject } from "@/server/events/event.service";

/**
 * Recommendation funnel tracking: impression → click → add to cart → purchase, one row per
 * (requestId, productId). Clients only send ids; everything else (position, reason,
 * algorithm version, score) is read from the server-side served set, and the subject must
 * match the one the set was served to.
 */
function belongsTo(served: ServedSet, subject: EventSubject): boolean {
  return (served.userId !== null && served.userId === subject.userId) || (served.sessionId !== null && served.sessionId === subject.sessionId);
}

function rows(requestId: string, served: ServedSet, subject: EventSubject, productIds: Set<string>) {
  return served.items
    .filter((item) => productIds.has(item.productId))
    .map((item) => ({
      requestId,
      surface: served.surface as RecommendationSurface,
      userId: subject.userId ?? served.userId,
      sessionId: subject.sessionId,
      productId: item.productId,
      position: item.position,
      algorithmVersion: item.algorithmVersion,
      reason: item.reason as RecommendationReason,
      score: item.score,
    }));
}

export async function recordImpressions(subject: EventSubject, requestId: string, productIds: string[]): Promise<number> {
  const served = await readServedSet(requestId);
  if (!served || !belongsTo(served, subject)) return 0;
  const result = await prisma.recommendationImpression.createMany({ data: rows(requestId, served, subject, new Set(productIds)), skipDuplicates: true });
  return result.count;
}

export async function recordClick(subject: EventSubject, requestId: string, productId: string): Promise<boolean> {
  const served = await readServedSet(requestId);
  if (!served || !belongsTo(served, subject) || !served.items.some((item) => item.productId === productId)) return false;
  // The click may beat the impression beacon; make sure the row exists first.
  await prisma.recommendationImpression.createMany({ data: rows(requestId, served, subject, new Set([productId])), skipDuplicates: true });
  await prisma.recommendationImpression.updateMany({ where: { requestId, productId, clickedAt: null }, data: { clickedAt: new Date() } });
  await recordEvent({ type: "RECOMMENDATION_CLICK", subject, productId, metadata: { requestId, surface: served.surface } });
  return true;
}

/** Called by CartService when an add carries the recommendation request it came from. */
export async function attributeCartAdd(db: Db, requestId: string, productId: string): Promise<void> {
  await db.recommendationImpression.updateMany({ where: { requestId, productId, addedToCartAt: null }, data: { addedToCartAt: new Date() } });
}

/** Called in the payment-finalisation transaction for order lines with attribution. */
export async function attributePurchase(db: Db, orderId: string, lines: { recommendationRequestId: string | null; productId: string; lineTotalMinor: number }[]) {
  for (const line of lines) {
    if (!line.recommendationRequestId) continue;
    await db.recommendationImpression.updateMany({
      where: { requestId: line.recommendationRequestId, productId: line.productId, purchasedAt: null },
      data: { purchasedAt: new Date(), orderId, revenueMinor: line.lineTotalMinor },
    });
  }
}
