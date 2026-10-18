import { cosine, featureGroup, outfitSlot, productFeatures, type FeatureVector, type ProductAttributes } from "@/server/personalization/features";
import { asOf, confidence, priceCenterMinor, summarize } from "@/server/personalization/profile";
import { explorationSlots, interleave, mmrRerank, seededUnit } from "@/server/personalization/engine/diversity";
import type { Candidate, RecommendationContext, RecommendationReason, RecommendationStrategy, ScoredRecommendation } from "@/server/personalization/engine/types";

/**
 * content-v1: content-based ranking over weighted implicit feedback.
 *
 *   relevance = 0.72·cos(user⁺, item) + 0.18·priceFit + 0.10·sizeFit − 0.35·cos(user⁻, item)
 *   prior     = 0.50·popularity + 0.30·trending + 0.20·freshness
 *   base      = c·relevance + (1 − c)·prior          c = confidence(signal mass)
 *   score     = 0.88·base + 0.12·prior − penalties + tiny seeded jitter
 *
 * then MMR diversity, brand/category caps and ~20% exploration slots. Purchased items are
 * excluded; carted, wishlisted, over-viewed and repeatedly-ignored items are demoted.
 */
export const CONTENT_V1 = "content-v1";

type Scored = {
  candidate: Candidate;
  vector: FeatureVector;
  score: number;
  affinity: number;
  prior: number;
  priceFit: number;
  reason: RecommendationReason;
  explanation: string;
  fit: number;
};

const PRICE_SIGMA = 0.35;

/**
 * How well a gendered product fits what the shopper actually engages with (learned from
 * behaviour, never from a declared attribute). Unisex items always fit; a womenswear item for
 * someone whose signal is menswear + unisex is demoted, and vice versa. Unknown → neutral.
 */
export function genderFit(weights: Record<string, number>, gender: string): number {
  if (gender === "UNISEX") return 1;
  const women = Math.max(0, weights["gender:women"] ?? 0);
  const men = Math.max(0, weights["gender:men"] ?? 0);
  const unisex = Math.max(0, weights["gender:unisex"] ?? 0);
  const total = women + men + unisex;
  if (total < 1e-6) return 1;
  const own = gender === "WOMEN" ? women : men;
  const other = gender === "WOMEN" ? men : women;
  if (own >= 0.15 * total) return 1;
  return other > own ? 0.45 : 0.8;
}

function positiveAndNegative(weights: Record<string, number>): { positive: FeatureVector; negative: FeatureVector } {
  const positive: FeatureVector = new Map();
  const negative: FeatureVector = new Map();
  for (const [key, value] of Object.entries(weights)) {
    if (value > 0) positive.set(key, value);
    else if (value < 0) negative.set(key, -value);
  }
  return { positive, negative };
}

function prettify(slug: string): string {
  return slug.replaceAll("-", " ");
}

/** Which feature group (style, category, brand…) contributed most to the match, and via which key. */
function topContribution(user: FeatureVector, item: FeatureVector): { group: ReturnType<typeof featureGroup>; key: string } | null {
  const groups = new Map<ReturnType<typeof featureGroup>, { total: number; key: string; best: number }>();
  for (const [key, weight] of item) {
    const preference = user.get(key);
    if (!preference) continue;
    const group = featureGroup(key);
    if (group === "gender" || group === "department" || group === "price") continue;
    const contribution = preference * weight;
    const entry = groups.get(group) ?? { total: 0, key, best: 0 };
    entry.total += contribution;
    if (contribution > entry.best) {
      entry.best = contribution;
      entry.key = key;
    }
    groups.set(group, entry);
  }
  let winner: { group: ReturnType<typeof featureGroup>; key: string; total: number } | null = null;
  for (const [group, entry] of groups) if (!winner || entry.total > winner.total) winner = { group, key: entry.key, total: entry.total };
  return winner;
}

function maxSimilarity(vector: FeatureVector, ids: Iterable<string>, vectors: Map<string, FeatureVector>, selfId: string): { id: string | null; similarity: number } {
  let best: { id: string | null; similarity: number } = { id: null, similarity: 0 };
  for (const id of ids) {
    if (id === selfId) continue;
    const other = vectors.get(id);
    if (!other) continue;
    const similarity = cosine(vector, other);
    if (similarity > best.similarity) best = { id, similarity };
  }
  return best;
}

export class ContentBasedStrategy implements RecommendationStrategy {
  readonly version = CONTENT_V1;

  recommend(context: RecommendationContext, candidates: Candidate[], limit: number): ScoredRecommendation[] {
    const { interactions, surface } = context;
    const profile = asOf(context.profile, context.now);
    const conf = confidence(profile);
    const { positive: user, negative } = positiveAndNegative(profile.weights);
    const summary = summarize(profile);
    const priceCenter = priceCenterMinor(profile);
    const preferredCategories = new Set(summary.topCategories.slice(0, 3));
    const topSizes = new Set(summary.topSizes);

    const interactedVectors = new Map<string, FeatureVector>();
    for (const [id, attributes] of interactions.interacted) interactedVectors.set(id, productFeatures(attributes));
    const anchorVectors = context.anchors.map((anchor) => ({ anchor, vector: productFeatures(anchor) }));
    const anchorIds = new Set(context.anchors.map((anchor) => anchor.id));
    const purchasedProducts = [...interactions.purchased].flatMap((id) => interactions.interacted.get(id) ?? []);

    const scored: Scored[] = [];
    for (const candidate of candidates) {
      if (interactions.purchased.has(candidate.id) || anchorIds.has(candidate.id)) continue;
      const vector = productFeatures(candidate);
      const affinity = user.size ? cosine(user, vector) : 0;
      const negativeAffinity = negative.size ? cosine(negative, vector) : 0;
      const priceFit = priceCenter
        ? Math.exp(-((Math.log(candidate.priceMinor) - Math.log(priceCenter)) ** 2) / (2 * PRICE_SIGMA ** 2))
        : 0;
      const sizeFit = topSizes.size === 0 ? 0.5 : candidate.sizesInStock.some((size) => topSizes.has(size)) ? 1 : 0;
      const freshness = Math.exp(-candidate.ageDays / 45);
      const prior = 0.5 * candidate.popularity + 0.3 * candidate.trending + 0.2 * freshness;
      const relevance = 0.72 * affinity + 0.18 * priceFit + 0.1 * sizeFit - 0.35 * negativeAffinity;

      let base: number;
      if (surface === "PRODUCT" && anchorVectors.length) {
        const anchorSimilarity = Math.max(...anchorVectors.map(({ vector: anchor }) => cosine(anchor, vector)));
        base = 0.55 * anchorSimilarity + 0.25 * conf * relevance + 0.2 * prior;
      } else if (surface === "CART" && anchorVectors.length) {
        // Complete the look: same style, different outfit slot from what is in the bag.
        const complement = Math.max(
          ...anchorVectors.map(({ anchor }) =>
            anchor.style === candidate.style && outfitSlot(anchor.categorySlug) !== outfitSlot(candidate.categorySlug) ? 1 : 0,
          ),
        );
        base = 0.5 * complement + 0.3 * conf * relevance + 0.2 * prior;
      } else {
        base = conf * relevance + (1 - conf) * prior;
      }

      const fit = conf >= 0.15 ? genderFit(profile.weights, candidate.gender) : 1;
      let score = (0.88 * base + 0.12 * prior) * fit + seededUnit(`${context.seed}:${candidate.id}`) * 0.015;
      // Same style, different outfit slot from something they bought: it completes an outfit.
      const completes =
        fit >= 0.8
          ? purchasedProducts.find((bought) => bought.style === candidate.style && outfitSlot(bought.categorySlug) !== outfitSlot(candidate.categorySlug))
          : undefined;
      if (completes) score += 0.05 * conf;
      if (interactions.inCart.has(candidate.id)) score *= 0.5;
      if (interactions.wishlisted.has(candidate.id)) score *= 0.6;
      if ((interactions.recentViews.get(candidate.id) ?? 0) >= 4) score -= 0.06;
      const ignored = interactions.unclickedImpressions.get(candidate.id) ?? 0;
      if (ignored >= 3) score -= Math.min(0.16, 0.04 * (ignored - 2));

      const { reason, explanation } = this.explain({
        candidate,
        vector,
        user,
        conf,
        affinity,
        priceFit,
        prior,
        preferredCategories,
        interactions,
        interactedVectors,
        completesPurchaseId: completes?.id ?? null,
        surface,
      });
      scored.push({ candidate, vector, score, affinity, prior, priceFit, reason, explanation, fit });
    }

    // Exploration: popular items outside the shopper's strongest categories, only once we
    // have enough signal to know what "outside" means.
    const slots = conf >= 0.25 && surface !== "PRODUCT" ? explorationSlots(limit) : [];
    const explorationPool = slots.length
      ? scored
          // Discovery means a new category, not a wrong audience.
          .filter((item) => item.fit >= 1 && item.affinity < 0.4 && !preferredCategories.has(item.candidate.categorySlug) && item.candidate.popularity >= 0.2)
          .sort((a, b) => b.prior - a.prior)
      : [];
    const explorationIds = new Set(explorationPool.slice(0, slots.length * 2).map((item) => item.candidate.id));

    const ranked = mmrRerank(
      scored
        .filter((item) => !explorationIds.has(item.candidate.id))
        .map((item) => ({ ...item, productId: item.candidate.id, brand: item.candidate.brandSlug, category: item.candidate.categorySlug })),
      { limit: limit - slots.length },
    );
    const chosenIds = new Set(ranked.map((item) => item.productId));
    const exploration = explorationPool
      .filter((item) => !chosenIds.has(item.candidate.id))
      .slice(0, slots.length)
      .map((item) => ({ ...item, reason: "DISCOVERY" as const, explanation: "Something new to explore" }));

    return interleave<Scored>(ranked, exploration, slots, limit).map((item) => ({
      productId: item.candidate.id,
      score: Math.round(item.score * 10_000) / 10_000,
      reason: item.reason,
      explanation: item.explanation,
      algorithmVersion: this.version,
    }));
  }

  private explain(input: {
    candidate: Candidate;
    vector: FeatureVector;
    user: FeatureVector;
    conf: number;
    affinity: number;
    priceFit: number;
    prior: number;
    preferredCategories: Set<string>;
    interactions: RecommendationContext["interactions"];
    interactedVectors: Map<string, FeatureVector>;
    completesPurchaseId: string | null;
    surface: RecommendationContext["surface"];
  }): { reason: RecommendationReason; explanation: string } {
    const { candidate, interactions } = input;
    const name = (id: string | null) => (id ? interactions.names.get(id) ?? "a recent find" : "a recent find");

    if (input.surface === "PRODUCT") return { reason: "SIMILAR_TO_VIEWED_PRODUCT", explanation: "A similar feel to this piece" };
    if (input.surface === "CART") return { reason: "COMPLETES_PURCHASE", explanation: "Completes the look" };

    if (input.conf < 0.15) {
      if (candidate.ageDays <= 21) return { reason: "NEW_ARRIVAL", explanation: "New this season" };
      return { reason: "TRENDING", explanation: candidate.trending >= 0.5 ? "Trending this week" : "A customer favourite" };
    }

    const wishlist = maxSimilarity(input.vector, interactions.wishlisted, input.interactedVectors, candidate.id);
    if (wishlist.similarity >= 0.6) return { reason: "BASED_ON_WISHLIST", explanation: `Because you saved the ${name(wishlist.id)}` };
    if (input.completesPurchaseId) return { reason: "COMPLETES_PURCHASE", explanation: `Pairs with your ${name(input.completesPurchaseId)}` };
    const viewed = maxSimilarity(input.vector, interactions.recentViews.keys(), input.interactedVectors, candidate.id);
    if (viewed.similarity >= 0.68) return { reason: "SIMILAR_TO_VIEWED_PRODUCT", explanation: `Similar to the ${name(viewed.id)} you viewed` };

    if (candidate.trending >= 0.6 && input.preferredCategories.has(candidate.categorySlug)) {
      return { reason: "TRENDING_IN_PREFERRED_CATEGORY", explanation: `Trending in ${candidate.categoryName.toLowerCase()}` };
    }
    const top = topContribution(input.user, input.vector);
    if (top?.group === "style") return { reason: "PREFERRED_STYLE", explanation: `Based on your interest in ${prettify(top.key.slice(6))}` };
    if (top?.group === "category") return { reason: "PREFERRED_CATEGORY", explanation: `Because you've been browsing ${candidate.categoryName.toLowerCase()}` };
    if (top?.group === "brand") return { reason: "PREFERRED_BRAND", explanation: `More from ${candidate.brandName}` };
    if (input.priceFit >= 0.85 && input.affinity < 0.3) return { reason: "PRICE_MATCH", explanation: "In your usual price range" };
    if (top?.group === "fit") return { reason: "PREFERRED_STYLE", explanation: `More ${prettify(top.key.slice(4))} fits` };
    if (top?.group === "color") return { reason: "PREFERRED_STYLE", explanation: `In the ${prettify(top.key.slice(6))} tones you like` };
    return { reason: "TRENDING", explanation: "Popular right now" };
  }
}

export type { ProductAttributes };
