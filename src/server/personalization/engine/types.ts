import type { FeatureVector, ProductAttributes } from "@/server/personalization/features";
import type { ProfileState } from "@/server/personalization/profile";

export type RecommendationReason =
  | "SIMILAR_TO_VIEWED_PRODUCT"
  | "BASED_ON_WISHLIST"
  | "COMPLETES_PURCHASE"
  | "PREFERRED_CATEGORY"
  | "PREFERRED_BRAND"
  | "PREFERRED_STYLE"
  | "PRICE_MATCH"
  | "TRENDING_IN_PREFERRED_CATEGORY"
  | "TRENDING"
  | "NEW_ARRIVAL"
  | "DISCOVERY";

export type Surface = "HOME" | "PRODUCT" | "CART" | "ACCOUNT";

/** Everything a strategy may know about one candidate product. */
export type Candidate = ProductAttributes & {
  name: string;
  brandName: string;
  categoryName: string;
  /** Normalised 0..1 popularity (decayed demand) within the candidate pool. */
  popularity: number;
  /** Normalised 0..1 recent momentum. */
  trending: number;
  /** Days since publication. */
  ageDays: number;
  /** Sizes with available stock (for "in your size"). */
  sizesInStock: string[];
};

export type Interactions = {
  purchased: Set<string>;
  wishlisted: Set<string>;
  inCart: Set<string>;
  /** productId → views in the last 14 days. */
  recentViews: Map<string, number>;
  /** productId → impressions without a click in the last 7 days. */
  unclickedImpressions: Map<string, number>;
  /** Display names for explanations ("Because you saved the …"). */
  names: Map<string, string>;
  /** Attributes of every product referenced above, for item-to-item similarity. */
  interacted: Map<string, ProductAttributes>;
};

export type RecommendationContext = {
  surface: Surface;
  profile: ProfileState;
  interactions: Interactions;
  /** Product the shopper is looking at (PDP) or carts lines (CART). */
  anchors: ProductAttributes[];
  /** Deterministic per-subject-per-day seed: stable lists within a day, variety across days. */
  seed: string;
  now: number;
};

export type ScoredRecommendation = {
  productId: string;
  score: number;
  reason: RecommendationReason;
  /** Human copy for the "why" chip. Never contains scores. */
  explanation: string;
  algorithmVersion: string;
};

/**
 * Pluggable ranking strategy. The service handles I/O (profile, candidates, caching,
 * hydration, logging); a strategy is a pure function of its inputs, so new models
 * (collaborative filtering, embeddings, learning-to-rank) plug in without touching callers,
 * and two strategies can run side by side in an A/B test keyed by `version`.
 */
export interface RecommendationStrategy {
  readonly version: string;
  recommend(context: RecommendationContext, candidates: Candidate[], limit: number): ScoredRecommendation[];
}

export type VectorIndex = Map<string, FeatureVector>;
