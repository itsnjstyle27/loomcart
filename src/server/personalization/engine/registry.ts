import { ContentBasedStrategy, CONTENT_V1 } from "@/server/personalization/engine/content-v1";
import { PopularityStrategy, POPULARITY_V1 } from "@/server/personalization/engine/popularity";
import { seededUnit } from "@/server/personalization/engine/diversity";
import type { RecommendationStrategy } from "@/server/personalization/engine/types";

/**
 * Strategy registry and experiment assignment.
 *
 * `RECOMMENDER_EXPERIMENT="content-v1:90,popularity-v1:10"` splits traffic deterministically
 * by subject (user or visitor id), so a shopper always sees the same arm and impressions,
 * clicks and purchases are attributable per `algorithmVersion`. Shipping a new model is:
 * implement RecommendationStrategy, register it here, give it a share.
 */
const strategies: Record<string, RecommendationStrategy> = {
  [CONTENT_V1]: new ContentBasedStrategy(),
  [POPULARITY_V1]: new PopularityStrategy(),
};

export const DEFAULT_STRATEGY = CONTENT_V1;

export function parseExperiment(config: string | undefined): { version: string; share: number }[] {
  if (!config) return [{ version: DEFAULT_STRATEGY, share: 100 }];
  const arms = config
    .split(",")
    .map((part) => part.trim().split(":"))
    .flatMap(([version, share]) => (version && strategies[version] && Number(share) > 0 ? [{ version, share: Number(share) }] : []));
  return arms.length > 0 ? arms : [{ version: DEFAULT_STRATEGY, share: 100 }];
}

export function assignStrategy(subjectId: string, config = process.env.RECOMMENDER_EXPERIMENT): RecommendationStrategy {
  const arms = parseExperiment(config);
  const total = arms.reduce((sum, arm) => sum + arm.share, 0);
  let point = seededUnit(`experiment:${subjectId}`) * total;
  for (const arm of arms) {
    if (point < arm.share) return strategies[arm.version]!;
    point -= arm.share;
  }
  return strategies[DEFAULT_STRATEGY]!;
}

export function getStrategy(version: string): RecommendationStrategy | undefined {
  return strategies[version];
}
