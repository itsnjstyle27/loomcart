import { productFeatures, queryFeatures, type FeatureVector, type ProductAttributes } from "@/server/personalization/features";

/**
 * Preference profile as an exponentially time-decayed sum of implicit-feedback signals.
 *
 *   w_k(t) = Σ_events  weight(event) · feature_k(product) · 2^(-(t - t_event) / H)
 *
 * The sum can be maintained incrementally: before adding a signal at time t, multiply every
 * stored weight by 2^(-(t - anchor)/H) and move the anchor to t. A streaming update is O(#keys)
 * and never re-reads history; a full rebuild replays the raw events through the same `fold`,
 * so both paths produce identical profiles by construction.
 */
export const PROFILE_VERSION = "profile-v1";
export const HALF_LIFE_DAYS = 21;
const HALF_LIFE_MS = HALF_LIFE_DAYS * 86_400_000;
const MAX_KEYS = 250;
const PRUNE_BELOW = 0.005;

export type SignalType =
  | "PRODUCT_VIEW"
  | "REPEATED_VIEW"
  | "ENGAGED_VIEW"
  | "PRODUCT_CLICK"
  | "RECOMMENDATION_CLICK"
  | "WISHLIST_ADD"
  | "WISHLIST_REMOVE"
  | "CART_ADD"
  | "CART_REMOVE"
  | "PURCHASE"
  | "SEARCH"
  | "CATEGORY_VIEW"
  | "BRAND_VIEW";

/**
 * Implicit-feedback weights. Intent strengthens from browsing to buying; removals are
 * negative evidence but weaker than the original positive, because people tidy wishlists.
 */
export const signalWeights: Record<SignalType, number> = {
  PRODUCT_CLICK: 0.5,
  PRODUCT_VIEW: 1,
  RECOMMENDATION_CLICK: 1,
  REPEATED_VIEW: 1.6,
  ENGAGED_VIEW: 0.6,
  SEARCH: 0.8,
  CATEGORY_VIEW: 0.6,
  BRAND_VIEW: 0.6,
  WISHLIST_ADD: 4,
  CART_ADD: 5,
  PURCHASE: 8,
  WISHLIST_REMOVE: -2,
  CART_REMOVE: -1.5,
};

export type Signal = {
  type: SignalType;
  at: number;
  product?: ProductAttributes;
  /** Colour family the shopper chose (cart/wishlist with a variant). */
  color?: string;
  size?: string;
  query?: string;
  categorySlug?: string;
  brandSlug?: string;
};

export type ProfileState = {
  weights: Record<string, number>;
  sizes: Record<string, number>;
  /** Σ w·ln(price) and Σ w over positive product signals (decayed), for the price centre. */
  priceLogSum: number;
  priceWeight: number;
  signalMass: number;
  eventCount: number;
  anchorAt: number;
  lastEventAt: number | null;
};

export function emptyProfile(now = Date.now()): ProfileState {
  return { weights: {}, sizes: {}, priceLogSum: 0, priceWeight: 0, signalMass: 0, eventCount: 0, anchorAt: now, lastEventAt: null };
}

export function decayFactor(fromMs: number, toMs: number): number {
  return Math.pow(0.5, Math.max(0, toMs - fromMs) / HALF_LIFE_MS);
}

function decayed(state: ProfileState, to: number): ProfileState {
  const factor = decayFactor(state.anchorAt, to);
  if (factor === 1) return { ...state, weights: { ...state.weights }, sizes: { ...state.sizes } };
  const scale = (record: Record<string, number>) => Object.fromEntries(Object.entries(record).map(([key, value]) => [key, value * factor]));
  return {
    ...state,
    weights: scale(state.weights),
    sizes: scale(state.sizes),
    priceLogSum: state.priceLogSum * factor,
    priceWeight: state.priceWeight * factor,
    signalMass: state.signalMass * factor,
    anchorAt: Math.max(state.anchorAt, to),
  };
}

function signalVector(signal: Signal): FeatureVector {
  if (signal.product) return productFeatures(signal.product, signal.color);
  if (signal.type === "SEARCH" && signal.query) return queryFeatures(signal.query);
  const vector: FeatureVector = new Map();
  if (signal.categorySlug) vector.set(`cat:${signal.categorySlug}`, 1);
  if (signal.brandSlug) vector.set(`brand:${signal.brandSlug}`, 1);
  return vector;
}

function prune(weights: Record<string, number>): Record<string, number> {
  const entries = Object.entries(weights).filter(([, value]) => Math.abs(value) >= PRUNE_BELOW);
  if (entries.length <= MAX_KEYS) return Object.fromEntries(entries);
  return Object.fromEntries(entries.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, MAX_KEYS));
}

/** Apply one signal. Signals may arrive slightly out of order; older ones are decayed to the anchor. */
export function applySignal(state: ProfileState, signal: Signal): ProfileState {
  const weight = signalWeights[signal.type];
  const next = decayed(state, signal.at);
  // A late-arriving signal is down-weighted by its age relative to the current anchor.
  const effective = weight * decayFactor(signal.at, next.anchorAt);

  for (const [key, value] of signalVector(signal)) {
    next.weights[key] = (next.weights[key] ?? 0) + effective * value;
  }
  if (signal.size && effective > 0) next.sizes[signal.size] = (next.sizes[signal.size] ?? 0) + effective;
  if (signal.product && effective > 0) {
    next.priceLogSum += effective * Math.log(Math.max(signal.product.priceMinor, 100));
    next.priceWeight += effective;
  }
  if (effective > 0) next.signalMass += effective;
  next.weights = prune(next.weights);
  next.eventCount += 1;
  next.lastEventAt = Math.max(next.lastEventAt ?? 0, signal.at);
  return next;
}

/** Full rebuild: replay signals oldest → newest. */
export function fold(signals: Signal[], now = Date.now()): ProfileState {
  const ordered = [...signals].sort((a, b) => a.at - b.at);
  const start = ordered[0]?.at ?? now;
  const state = ordered.reduce(applySignal, emptyProfile(start));
  return decayed(state, now);
}

/** Read the profile as of `now` (decay applied, nothing persisted). */
export function asOf(state: ProfileState, now = Date.now()): ProfileState {
  return decayed(state, now);
}

export function priceCenterMinor(state: ProfileState): number | null {
  // Rounded to whole rupees: it is a preference, not a price.
  return state.priceWeight > 0.05 ? Math.round(Math.exp(state.priceLogSum / state.priceWeight) / 100) * 100 : null;
}

function topKeys(weights: Record<string, number>, prefix: string, limit: number): string[] {
  return Object.entries(weights)
    .filter(([key, value]) => key.startsWith(prefix) && value > 0.05)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([key]) => key.slice(prefix.length));
}

export function summarize(state: ProfileState) {
  return {
    topCategories: topKeys(state.weights, "cat:", 5),
    topBrands: topKeys(state.weights, "brand:", 5),
    topColors: topKeys(state.weights, "color:", 5),
    topStyles: topKeys(state.weights, "style:", 4),
    topSizes: Object.entries(state.sizes)
      .filter(([, value]) => value > 0.05)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([size]) => size),
    priceCenterMinor: priceCenterMinor(state),
  };
}

/**
 * Confidence in personal relevance, from decayed positive signal mass. ~2 cart adds or
 * ~8 views give ≈0.6; it drives the cold-start → personalised blend smoothly instead of a
 * hard "enough data" switch.
 */
export function confidence(state: Pick<ProfileState, "signalMass">): number {
  return 1 - Math.exp(-state.signalMass / 9);
}
