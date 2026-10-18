import { randomUUID } from "node:crypto";
import { prisma } from "@/server/db/client";
import { findAvailability, findProductCardsByIds } from "@/server/catalog/catalog.repository";
import { loadAttributes, loadCandidates } from "@/server/personalization/attributes.repository";
import { getProfileState, sessionProfile } from "@/server/personalization/preference.service";
import { asOf, emptyProfile, summarize, type ProfileState } from "@/server/personalization/profile";
import { assignStrategy } from "@/server/personalization/engine/registry";
import type { Interactions, RecommendationReason, RecommendationStrategy, Surface } from "@/server/personalization/engine/types";
import {
  cacheKeyFor,
  readCachedList,
  rememberServedSet,
  subjectKey,
  ttlFor,
  writeCachedList,
  type CachedList,
  type Subject,
} from "@/server/personalization/recommendation-cache";
import { logger } from "@/server/observability/logger";
import type { ProductCard } from "@/shared/types/catalog";

/**
 * RecommendationService: the only entry point the UI uses for personalised products.
 *
 *   subject → strategy (A/B arm) → cache? → [profile + interactions + candidates → rank] →
 *   cache → hydrate cards → drop anything no longer available → log served set → UI
 *
 * Ranking is pure (engine/); this module owns I/O. The cached list holds ids and reasons only,
 * and availability is re-checked live on every read, so a stale cache can never surface a
 * product that just sold out.
 */
export type RecommendationItem = {
  product: ProductCard;
  reason: RecommendationReason;
  explanation: string;
  position: number;
};

export type RecommendationSet = {
  requestId: string;
  algorithmVersion: string;
  surface: Surface;
  personalized: boolean;
  items: RecommendationItem[];
};

const RANKED_DEPTH = 24;
const log = logger.child("recommendations");

async function loadInteractions(subject: Subject, now: number): Promise<Interactions> {
  const since14 = new Date(now - 14 * 86_400_000);
  const since7 = new Date(now - 7 * 86_400_000);
  const actor = subject.userId ? { userId: subject.userId } : subject.sessionId ? { sessionId: subject.sessionId, userId: null } : null;
  if (!actor) {
    return { purchased: new Set(), wishlisted: new Set(), inCart: new Set(), recentViews: new Map(), unclickedImpressions: new Map(), names: new Map(), interacted: new Map() };
  }

  const [purchased, wishlisted, cartItems, views, impressions] = await Promise.all([
    subject.userId
      ? prisma.orderItem.findMany({
          where: { order: { userId: subject.userId, status: { in: ["PAID", "PROCESSING", "SHIPPED", "DELIVERED"] } } },
          select: { productId: true },
          distinct: ["productId"],
          take: 100,
        })
      : Promise.resolve([]),
    subject.userId ? prisma.wishlistItem.findMany({ where: { userId: subject.userId }, select: { productId: true }, take: 100 }) : Promise.resolve([]),
    subject.userId
      ? prisma.cartItem.findMany({ where: { cart: { userId: subject.userId, status: "ACTIVE" } }, select: { productId: true } })
      : Promise.resolve([]),
    prisma.userEvent.groupBy({
      by: ["productId"],
      where: { ...actor, type: "PRODUCT_VIEW", occurredAt: { gte: since14 }, productId: { not: null } },
      _count: { _all: true },
      orderBy: { _count: { productId: "desc" } },
      take: 50,
    }),
    prisma.recommendationImpression.groupBy({
      by: ["productId"],
      where: { ...(subject.userId ? { userId: subject.userId } : { sessionId: subject.sessionId ?? "" }), clickedAt: null, createdAt: { gte: since7 } },
      _count: { _all: true },
      orderBy: { _count: { productId: "desc" } },
      take: 200,
    }),
  ]);

  const recentViews = new Map(views.flatMap((row) => (row.productId ? [[row.productId, row._count._all] as const] : [])));
  const ids = new Set([...purchased.map((row) => row.productId), ...wishlisted.map((row) => row.productId), ...recentViews.keys()]);
  const attributes = await loadAttributes(prisma, [...ids].slice(0, 120));
  return {
    purchased: new Set(purchased.map((row) => row.productId)),
    wishlisted: new Set(wishlisted.map((row) => row.productId)),
    inCart: new Set(cartItems.map((row) => row.productId)),
    recentViews,
    unclickedImpressions: new Map(impressions.map((row) => [row.productId, row._count._all])),
    names: new Map([...attributes.values()].map((product) => [product.id, product.name])),
    interacted: attributes,
  };
}

async function loadProfile(subject: Subject, now: number): Promise<ProfileState> {
  if (subject.userId) return getProfileState(subject.userId);
  if (subject.sessionId) return sessionProfile(subject.sessionId, now);
  return emptyProfile(now);
}

async function rank(subject: Subject, surface: Surface, anchorIds: string[], strategy: RecommendationStrategy, now: number): Promise<CachedList> {
  const [profile, interactions, anchors] = await Promise.all([
    loadProfile(subject, now),
    loadInteractions(subject, now),
    loadAttributes(prisma, anchorIds),
  ]);
  const summary = summarize(asOf(profile, now));
  const candidates = await loadCandidates(prisma, {
    categories: [...summary.topCategories, ...[...anchors.values()].map((anchor) => anchor.categorySlug)],
    styles: [...summary.topStyles, ...[...anchors.values()].map((anchor) => anchor.style)],
    brands: summary.topBrands.slice(0, 3),
  }, 200, now);
  const day = new Date(now).toISOString().slice(0, 10);
  return strategy.recommend(
    { surface, profile, interactions, anchors: [...anchors.values()], seed: `${subjectKey(subject)}:${day}`, now },
    candidates,
    RANKED_DEPTH,
  );
}

export async function getRecommendations(input: {
  surface: Surface;
  subject: Subject;
  anchorProductIds?: string[];
  limit?: number;
  excludeProductIds?: string[];
}): Promise<RecommendationSet> {
  const now = Date.now();
  const limit = Math.min(Math.max(input.limit ?? 8, 1), 16);
  const anchors = (input.anchorProductIds ?? []).slice(0, 5);
  const strategy = assignStrategy(input.subject.userId ?? input.subject.sessionId ?? "anon");
  const key = await cacheKeyFor(strategy.version, input.surface, input.subject, anchors.join(",") || "-");

  let list = await readCachedList(key);
  if (!list) {
    const started = performance.now();
    list = await rank(input.subject, input.surface, anchors, strategy, now);
    await writeCachedList(key, list, ttlFor(input.subject));
    log.debug("ranked recommendations", { surface: input.surface, version: strategy.version, count: list.length, ms: Math.round(performance.now() - started) });
  }

  // Live availability check: the cache may be minutes old, stock is not.
  const exclude = new Set([...(input.excludeProductIds ?? []), ...anchors]);
  const candidateIds = list.map((item) => item.productId).filter((id) => !exclude.has(id));
  const availability = await findAvailability(prisma, candidateIds);
  const availableIds = candidateIds.filter((id) => availability.get(id)).slice(0, limit);
  const cards = new Map((await findProductCardsByIds(prisma, availableIds)).map((card) => [card.id, card]));
  const byId = new Map(list.map((item) => [item.productId, item]));

  const items: RecommendationItem[] = availableIds.flatMap((id, index) => {
    const card = cards.get(id);
    const ranked = byId.get(id);
    return card && ranked ? [{ product: card, reason: ranked.reason as RecommendationReason, explanation: ranked.explanation, position: index + 1 }] : [];
  });

  const requestId = randomUUID();
  await rememberServedSet(requestId, {
    userId: input.subject.userId,
    sessionId: input.subject.sessionId,
    surface: input.surface,
    items: items.map((item) => ({
      productId: item.product.id,
      position: item.position,
      reason: item.reason,
      score: byId.get(item.product.id)?.score ?? 0,
      algorithmVersion: strategy.version,
    })),
  });

  const personalized = items.some((item) => !["TRENDING", "NEW_ARRIVAL"].includes(item.reason));
  return { requestId, algorithmVersion: strategy.version, surface: input.surface, personalized, items };
}
