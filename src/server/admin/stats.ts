/**
 * Small, dependency-free statistics for the admin analytics pages. Pure functions so they
 * are unit-tested directly.
 */

export function rate(numerator: number, denominator: number): number {
  return denominator > 0 ? numerator / denominator : 0;
}

/** Relative change versus a previous period; null when there is no baseline to compare to. */
export function percentChange(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return (current - previous) / previous;
}

/** Standard normal CDF (Abramowitz & Stegun 7.1.26 erf approximation, |error| < 1.5e-7). */
export function normalCdf(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erf = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return z >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}

export type RateComparison = {
  /** Relative lift of the variant over the baseline rate (0.25 = +25%). */
  lift: number | null;
  /** Two-sided p-value of a pooled two-proportion z-test. */
  pValue: number | null;
  significant: boolean;
  /** True when either arm is too small for the normal approximation to be trusted. */
  insufficientData: boolean;
};

/**
 * Compare two conversion rates (e.g. recommendation CTR of a candidate algorithm against the
 * control). Uses the pooled two-proportion z-test; requires at least `minEvents` successes
 * and failures in each arm before it will call anything significant.
 */
export function compareRates(
  variant: { successes: number; trials: number },
  control: { successes: number; trials: number },
  options: { alpha?: number; minEvents?: number } = {},
): RateComparison {
  const alpha = options.alpha ?? 0.05;
  const minEvents = options.minEvents ?? 5;
  const p1 = rate(variant.successes, variant.trials);
  const p2 = rate(control.successes, control.trials);
  const lift = p2 > 0 ? (p1 - p2) / p2 : null;
  const insufficientData = [variant, control].some((arm) => arm.successes < minEvents || arm.trials - arm.successes < minEvents);
  if (variant.trials === 0 || control.trials === 0) return { lift, pValue: null, significant: false, insufficientData: true };
  const pooled = (variant.successes + control.successes) / (variant.trials + control.trials);
  const standardError = Math.sqrt(pooled * (1 - pooled) * (1 / variant.trials + 1 / control.trials));
  if (standardError === 0) return { lift, pValue: null, significant: false, insufficientData };
  const z = (p1 - p2) / standardError;
  const pValue = 2 * (1 - normalCdf(Math.abs(z)));
  return { lift, pValue, significant: !insufficientData && pValue < alpha, insufficientData };
}
