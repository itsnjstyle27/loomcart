import type { Prisma } from "@/generated/prisma/client";
import type { UserEventType } from "@/generated/prisma/enums";
import { prisma, type Db } from "@/server/db/client";
import { getStore } from "@/server/cache/store";
import { loadAttributes } from "@/server/personalization/attributes.repository";
import { applySignalToUser } from "@/server/personalization/preference.service";
import { invalidateRecommendations, noteViewForInvalidation, type Subject } from "@/server/personalization/recommendation-cache";
import type { Signal, SignalType } from "@/server/personalization/profile";
import { recordAccountView, recordGuestView } from "@/server/recently-viewed/recently-viewed.service";
import type { ViewEntry } from "@/server/recently-viewed/history";
import { logger } from "@/server/observability/logger";

/**
 * EventTrackingService: the single funnel for behavioural signals.
 *
 * Client-originated events (views, clicks, searches, category/brand browsing) arrive via
 * POST /api/events; commerce events (cart, wishlist, purchase) are recorded by their own
 * services server-side and are rejected from the public endpoint, so a client cannot forge
 * high-weight signals. Each event:
 *   1. is appended to UserEvent (raw, immutable)
 *   2. updates the signed-in user's preference profile incrementally
 *   3. refreshes recommendation caches when the signal is significant
 */
const log = logger.child("events");
const VIEW_DEDUPE_SECONDS = 10 * 60;

export type EventSubject = Subject & { sessionId: string };

type RecordInput = {
  type: UserEventType;
  subject: EventSubject;
  productId?: string | null;
  categoryId?: string | null;
  brandId?: string | null;
  metadata?: Record<string, string | number | boolean | null>;
  /** Signal type when it differs from the stored type (e.g. REPEATED_VIEW). */
  signal?: SignalType;
  db?: Db;
};

const significant = new Set<UserEventType>(["WISHLIST_ADD", "WISHLIST_REMOVE", "CART_ADD", "CART_REMOVE", "PURCHASE"]);

/** Append one event and fan it out to the profile and caches. */
export async function recordEvent(input: RecordInput): Promise<{ id: string }> {
  const db = input.db ?? prisma;
  const attributes = input.productId ? (await loadAttributes(db, [input.productId])).get(input.productId) : undefined;
  if (input.productId && !attributes) throw new Error(`Unknown product ${input.productId}`);

  let categoryId = input.categoryId ?? null;
  let brandId = input.brandId ?? null;
  if (input.productId && (!categoryId || !brandId)) {
    const product = await db.product.findUnique({ where: { id: input.productId }, select: { categoryId: true, brandId: true } });
    categoryId ??= product?.categoryId ?? null;
    brandId ??= product?.brandId ?? null;
  }

  const event = await db.userEvent.create({
    data: {
      type: input.type,
      userId: input.subject.userId,
      sessionId: input.subject.sessionId,
      productId: input.productId ?? null,
      categoryId,
      brandId,
      metadata: (input.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
    },
    select: { id: true, occurredAt: true },
  });

  if (input.subject.userId && input.type !== "RECOMMENDATION_IMPRESSION") {
    const [category, brand] = await Promise.all([
      !input.productId && categoryId ? db.category.findUnique({ where: { id: categoryId }, select: { slug: true } }) : null,
      !input.productId && brandId ? db.brand.findUnique({ where: { id: brandId }, select: { slug: true } }) : null,
    ]);
    const signal: Signal = {
      type: input.signal ?? (input.type as SignalType),
      at: event.occurredAt.getTime(),
      product: attributes,
      color: typeof input.metadata?.colorFamily === "string" ? input.metadata.colorFamily : undefined,
      size: typeof input.metadata?.size === "string" ? input.metadata.size : undefined,
      query: typeof input.metadata?.query === "string" ? input.metadata.query : undefined,
      categorySlug: category?.slug,
      brandSlug: brand?.slug,
    };
    try {
      await applySignalToUser(input.subject.userId, signal);
    } catch (error) {
      // The raw event is stored; the nightly rebuild will reconcile the profile.
      log.warn("incremental profile update failed", { error, type: input.type });
    }
  }

  if (significant.has(input.type)) await invalidateRecommendations(input.subject);
  return { id: event.id };
}

/**
 * Product view: dedupe repeated reloads, update recently viewed, record the event with a
 * "repeat" flag (repeat views are a stronger signal), refresh recommendations periodically.
 */
export async function trackProductView(
  subject: EventSubject,
  productId: string,
  guestHistory: ViewEntry[],
): Promise<{ eventId: string | null; guestHistory: ViewEntry[] | null }> {
  const product = await prisma.product.findFirst({ where: { id: productId, status: "ACTIVE" }, select: { id: true } });
  if (!product) return { eventId: null, guestHistory: null };

  let repeat: boolean;
  let nextGuestHistory: ViewEntry[] | null = null;
  if (subject.userId) {
    repeat = (await recordAccountView(subject.userId, productId)).repeat;
  } else {
    repeat = guestHistory.some((entry) => entry.productId === productId);
    nextGuestHistory = recordGuestView(guestHistory, productId);
  }

  // A reload or back-and-forth within ten minutes is the same visit, not new interest.
  const dedupeKey = `ev:view:${subject.userId ?? subject.sessionId}:${productId}`;
  let fresh = true;
  try {
    fresh = await getStore().set(dedupeKey, "1", { ttlSeconds: VIEW_DEDUPE_SECONDS, onlyIfAbsent: true });
  } catch (error) {
    log.warn("view dedupe unavailable", { error });
  }
  if (!fresh) return { eventId: null, guestHistory: nextGuestHistory };

  const { id } = await recordEvent({
    type: "PRODUCT_VIEW",
    subject,
    productId,
    metadata: { repeat },
    signal: repeat ? "REPEATED_VIEW" : "PRODUCT_VIEW",
  });
  await noteViewForInvalidation(subject);
  return { eventId: id, guestHistory: nextGuestHistory };
}

/** Dwell time reported when the shopper leaves a product page; ≥30s counts as engaged. */
export async function trackEngagement(subject: EventSubject, eventId: string, dwellMs: number): Promise<void> {
  if (dwellMs < 30_000) return;
  // Conditional update: only the session that created the view, and only once.
  const updated = await prisma.$executeRaw`
    UPDATE "UserEvent"
    SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('engaged', true, 'dwellMs', ${Math.min(dwellMs, 3_600_000)}::int)
    WHERE id = ${eventId}::uuid AND "sessionId" = ${subject.sessionId} AND type = 'PRODUCT_VIEW'
      AND COALESCE((metadata->>'engaged')::boolean, false) = false`;
  if (updated === 0 || !subject.userId) return;
  const event = await prisma.userEvent.findUnique({ where: { id: eventId }, select: { productId: true, occurredAt: true } });
  if (!event?.productId) return;
  const product = (await loadAttributes(prisma, [event.productId])).get(event.productId);
  if (product) await applySignalToUser(subject.userId, { type: "ENGAGED_VIEW", at: Date.now(), product });
}

/**
 * Associate an anonymous visitor's behaviour with the account they just signed into, then
 * rebuild the profile so pre-login browsing personalises the very next page.
 */
export async function adoptSessionEvents(userId: string, sessionId: string): Promise<number> {
  const result = await prisma.userEvent.updateMany({
    where: { sessionId, userId: null, occurredAt: { gte: new Date(Date.now() - 30 * 86_400_000) } },
    data: { userId },
  });
  await prisma.recommendationImpression.updateMany({ where: { sessionId, userId: null }, data: { userId } });
  return result.count;
}
