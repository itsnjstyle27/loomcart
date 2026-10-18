/**
 * Money is always an integer number of minor units (paise for INR). Conversions to a display
 * string happen only at the edge, so arithmetic never touches floating point.
 */
export const DEFAULT_CURRENCY = "INR";

const formatters = new Map<string, Intl.NumberFormat>();

function formatter(currency: string, fractionDigits: number) {
  const key = `${currency}:${fractionDigits}`;
  let instance = formatters.get(key);
  if (!instance) {
    instance = new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    });
    formatters.set(key, instance);
  }
  return instance;
}

/** ₹2,499 for whole rupees, ₹2,499.50 when there are paise. */
export function formatMoney(minor: number, currency = DEFAULT_CURRENCY): string {
  const whole = minor % 100 === 0;
  return formatter(currency, whole ? 0 : 2).format(minor / 100);
}

export function rupeesToMinor(rupees: number): number {
  return Math.round(rupees * 100);
}

/** Percentage saved versus a compare-at price, rounded down so we never overstate a discount. */
export function discountPercent(priceMinor: number, compareAtMinor: number | null | undefined): number | null {
  if (!compareAtMinor || compareAtMinor <= priceMinor) return null;
  return Math.floor(((compareAtMinor - priceMinor) / compareAtMinor) * 100);
}

const compact = new Intl.NumberFormat("en-IN", { style: "currency", currency: DEFAULT_CURRENCY, notation: "compact", minimumFractionDigits: 0, maximumFractionDigits: 1 });

/** ₹12.5K, ₹1.3L, ₹2.4Cr: Indian-system compact amounts for dashboards and chart axes. */
export function formatCompactMoney(minor: number): string {
  return compact.format(minor / 100);
}
