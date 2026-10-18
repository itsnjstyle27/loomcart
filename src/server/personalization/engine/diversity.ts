import { cosine, type FeatureVector } from "@/server/personalization/features";

/**
 * Re-ranking for diversity with Maximal Marginal Relevance:
 *
 *   next = argmax_c  λ · score(c) − (1 − λ) · max_{s ∈ selected} sim(c, s)
 *
 * plus hard caps per brand and per category so a strong streetwear signal still yields a
 * varied rail instead of ten near-identical black tees. Exploration items are interleaved
 * at fixed positions so discovery is visible but never dominates the top slots.
 */
export type Rankable = { productId: string; score: number; brand: string; category: string; vector: FeatureVector };

export type DiversityOptions = {
  limit: number;
  lambda?: number;
  maxPerBrand?: number;
  maxPerCategory?: number;
};

export function mmrRerank<T extends Rankable>(items: T[], options: DiversityOptions): T[] {
  const { limit, lambda = 0.72 } = options;
  const maxPerBrand = options.maxPerBrand ?? Math.max(2, Math.ceil(limit / 3));
  const maxPerCategory = options.maxPerCategory ?? Math.max(2, Math.ceil(limit / 4));
  const pool = [...items].sort((a, b) => b.score - a.score);
  const selected: T[] = [];
  const brandCounts = new Map<string, number>();
  const categoryCounts = new Map<string, number>();

  // Normalise scores to 0..1 so λ trades off against similarity on a comparable scale.
  const max = pool[0]?.score ?? 1;
  const min = pool[pool.length - 1]?.score ?? 0;
  const span = max - min || 1;

  while (selected.length < limit && pool.length > 0) {
    let bestIndex = -1;
    let bestValue = Number.NEGATIVE_INFINITY;
    for (let index = 0; index < pool.length; index += 1) {
      const candidate = pool[index]!;
      if ((brandCounts.get(candidate.brand) ?? 0) >= maxPerBrand) continue;
      if ((categoryCounts.get(candidate.category) ?? 0) >= maxPerCategory) continue;
      const relevance = (candidate.score - min) / span;
      const redundancy = selected.reduce((worst, chosen) => Math.max(worst, cosine(candidate.vector, chosen.vector)), 0);
      const value = lambda * relevance - (1 - lambda) * redundancy;
      if (value > bestValue) {
        bestValue = value;
        bestIndex = index;
      }
    }
    if (bestIndex === -1) {
      // Caps exhausted the pool; relax them rather than return a short list.
      const [next] = pool.splice(0, 1);
      if (next) selected.push(next);
      continue;
    }
    const [chosen] = pool.splice(bestIndex, 1);
    if (!chosen) break;
    selected.push(chosen);
    brandCounts.set(chosen.brand, (brandCounts.get(chosen.brand) ?? 0) + 1);
    categoryCounts.set(chosen.category, (categoryCounts.get(chosen.category) ?? 0) + 1);
  }
  return selected;
}

/** Positions (0-based) reserved for exploration in a list of `limit` items: ~20%, never position 0. */
export function explorationSlots(limit: number, share = 0.2): number[] {
  const count = Math.floor(limit * share);
  if (count === 0) return [];
  const step = limit / count;
  return Array.from({ length: count }, (_, index) => Math.min(limit - 1, Math.round(step * (index + 1)) - 1)).filter((position) => position > 0);
}

/** Insert exploration items at their reserved positions, keeping relative order of the rest. */
export function interleave<T>(primary: T[], exploration: T[], slots: number[], limit: number): T[] {
  const result: T[] = [];
  let p = 0;
  let e = 0;
  for (let position = 0; position < limit; position += 1) {
    const wantsExploration = slots.includes(position) && e < exploration.length;
    if (wantsExploration) result.push(exploration[e++]!);
    else if (p < primary.length) result.push(primary[p++]!);
    else if (e < exploration.length) result.push(exploration[e++]!);
  }
  return result;
}

/** Deterministic pseudo-random in [0,1) from a string (FNV-1a), for stable tie-breaking. */
export function seededUnit(input: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return ((hash >>> 0) % 10_000) / 10_000;
}
