import { productFeatures } from "@/server/personalization/features";
import { mmrRerank, seededUnit } from "@/server/personalization/engine/diversity";
import type { RecommendationContext, RecommendationStrategy, ScoredRecommendation, Candidate } from "@/server/personalization/engine/types";

/**
 * popularity-v1: the non-personalised baseline. It serves as the cold-start fallback inside
 * content-v1 and as the control arm when A/B testing a personalised strategy: "is
 * personalisation beating what is simply popular?"
 */
export const POPULARITY_V1 = "popularity-v1";

export class PopularityStrategy implements RecommendationStrategy {
  readonly version = POPULARITY_V1;

  recommend(context: RecommendationContext, candidates: Candidate[], limit: number): ScoredRecommendation[] {
    const scored = candidates
      .filter((candidate) => !context.interactions.purchased.has(candidate.id) && !context.anchors.some((anchor) => anchor.id === candidate.id))
      .map((candidate) => ({
        candidate,
        productId: candidate.id,
        brand: candidate.brandSlug,
        category: candidate.categorySlug,
        vector: productFeatures(candidate),
        score:
          0.55 * candidate.popularity +
          0.3 * candidate.trending +
          0.15 * Math.exp(-candidate.ageDays / 45) +
          seededUnit(`${context.seed}:${candidate.id}`) * 0.01,
      }));
    return mmrRerank(scored, { limit, lambda: 0.85 }).map((item) => ({
      productId: item.productId,
      score: Math.round(item.score * 10_000) / 10_000,
      reason: item.candidate.ageDays <= 21 ? ("NEW_ARRIVAL" as const) : ("TRENDING" as const),
      explanation: item.candidate.ageDays <= 21 ? "New this season" : item.candidate.trending >= 0.5 ? "Trending this week" : "A customer favourite",
      algorithmVersion: this.version,
    }));
  }
}
