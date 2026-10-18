/**
 * Authoritative pricing engine. Pure functions over integer minor units: the same inputs
 * always produce the same totals, so the cart, checkout and order snapshot can never
 * disagree and every rule is unit-testable without a database.
 *
 * Indian retail prices are tax-inclusive (MRP includes GST). We therefore never add tax on
 * top; we compute the GST contained in each line for the invoice. Rates follow the apparel
 * and footwear slab (5% up to ₹2,500 per piece after discounts, 18% above); other goods
 * use 18%. The rule table is illustrative and isolated so finance can own it.
 */
export type TaxClass = "APPAREL" | "STANDARD";

export type PricingLine = {
  key: string;
  unitPriceMinor: number;
  quantity: number;
  taxClass: TaxClass;
};

export type CouponRule = {
  code: string;
  type: "PERCENTAGE" | "FIXED_AMOUNT" | "FREE_SHIPPING";
  value: number;
  maxDiscountMinor: number | null;
  minSubtotalMinor: number;
};

export type ShippingRule = {
  code: string;
  name: string;
  priceMinor: number;
  freeOverMinor: number | null;
};

export type PricedLine = {
  key: string;
  unitPriceMinor: number;
  quantity: number;
  subtotalMinor: number;
  discountMinor: number;
  taxRateBps: number;
  taxMinor: number;
  totalMinor: number;
};

export type CouponOutcome = { code: string; applied: boolean; reason?: string; freeShipping: boolean };

export type PricedOrder = {
  lines: PricedLine[];
  subtotalMinor: number;
  discountMinor: number;
  shippingMinor: number;
  taxMinor: number;
  totalMinor: number;
  coupon: CouponOutcome | null;
  shipping: { code: string; name: string } | null;
  /** How much more merchandise unlocks free shipping on the chosen method (0 if already free). */
  freeShippingRemainingMinor: number | null;
};

export const APPAREL_SLAB_THRESHOLD_MINOR = 2_500_00;
const LOW_SLAB_BPS = 500;
const HIGH_SLAB_BPS = 1_800;

export function taxRateBps(taxClass: TaxClass, netUnitPriceMinor: number): number {
  if (taxClass === "APPAREL") return netUnitPriceMinor <= APPAREL_SLAB_THRESHOLD_MINOR ? LOW_SLAB_BPS : HIGH_SLAB_BPS;
  return HIGH_SLAB_BPS;
}

/** GST contained in a tax-inclusive amount: amount × r / (1 + r). */
export function includedTax(amountMinor: number, rateBps: number): number {
  return Math.round((amountMinor * rateBps) / (10_000 + rateBps));
}

/**
 * Split `total` across `weights` proportionally using the largest-remainder method, so the
 * parts are integers that sum exactly to `total` (no paise lost or invented by rounding).
 */
export function allocate(total: number, weights: number[]): number[] {
  const weightSum = weights.reduce((sum, weight) => sum + weight, 0);
  if (total <= 0 || weightSum <= 0) return weights.map(() => 0);
  const raw = weights.map((weight) => (total * weight) / weightSum);
  const floors = raw.map(Math.floor);
  let remainder = total - floors.reduce((sum, value) => sum + value, 0);
  const order = raw.map((value, index) => ({ index, fraction: value - Math.floor(value) })).sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (const { index } of order) {
    if (remainder <= 0) break;
    floors[index] = (floors[index] ?? 0) + 1;
    remainder -= 1;
  }
  return floors;
}

export function evaluateCoupon(coupon: CouponRule, subtotalMinor: number): { discountMinor: number; outcome: CouponOutcome } {
  if (subtotalMinor < coupon.minSubtotalMinor) {
    return {
      discountMinor: 0,
      outcome: { code: coupon.code, applied: false, freeShipping: false, reason: `Add items worth ${coupon.minSubtotalMinor - subtotalMinor} more to use this code.` },
    };
  }
  if (coupon.type === "FREE_SHIPPING") {
    return { discountMinor: 0, outcome: { code: coupon.code, applied: true, freeShipping: true } };
  }
  let discount =
    coupon.type === "PERCENTAGE" ? Math.floor((subtotalMinor * Math.min(Math.max(coupon.value, 0), 90)) / 100) : Math.max(coupon.value, 0);
  if (coupon.maxDiscountMinor !== null) discount = Math.min(discount, coupon.maxDiscountMinor);
  discount = Math.min(discount, subtotalMinor);
  return { discountMinor: discount, outcome: { code: coupon.code, applied: discount > 0, freeShipping: false } };
}

export function priceOrder(
  lines: PricingLine[],
  options: { coupon?: CouponRule | null; shipping?: ShippingRule | null } = {},
): PricedOrder {
  for (const line of lines) {
    if (!Number.isInteger(line.unitPriceMinor) || line.unitPriceMinor < 0) throw new Error(`Invalid unit price for ${line.key}`);
    if (!Number.isInteger(line.quantity) || line.quantity < 1) throw new Error(`Invalid quantity for ${line.key}`);
  }

  const subtotals = lines.map((line) => line.unitPriceMinor * line.quantity);
  const subtotalMinor = subtotals.reduce((sum, value) => sum + value, 0);

  const couponResult = options.coupon ? evaluateCoupon(options.coupon, subtotalMinor) : null;
  const discountMinor = couponResult?.discountMinor ?? 0;
  const lineDiscounts = allocate(discountMinor, subtotals);

  const pricedLines: PricedLine[] = lines.map((line, index) => {
    const lineSubtotal = subtotals[index] ?? 0;
    const lineDiscount = lineDiscounts[index] ?? 0;
    const lineTotal = lineSubtotal - lineDiscount;
    // The slab depends on the per-piece value actually charged, after discount.
    const rate = taxRateBps(line.taxClass, Math.floor(lineTotal / line.quantity));
    return {
      key: line.key,
      unitPriceMinor: line.unitPriceMinor,
      quantity: line.quantity,
      subtotalMinor: lineSubtotal,
      discountMinor: lineDiscount,
      taxRateBps: rate,
      taxMinor: includedTax(lineTotal, rate),
      totalMinor: lineTotal,
    };
  });

  const merchandiseMinor = subtotalMinor - discountMinor;
  let shippingMinor = 0;
  let freeShippingRemainingMinor: number | null = null;
  const shipping = options.shipping ?? null;
  if (shipping && lines.length > 0) {
    const qualifiesFree = shipping.freeOverMinor !== null && merchandiseMinor >= shipping.freeOverMinor;
    shippingMinor = couponResult?.outcome.freeShipping || qualifiesFree ? 0 : shipping.priceMinor;
    freeShippingRemainingMinor = shipping.freeOverMinor === null ? null : Math.max(0, shipping.freeOverMinor - merchandiseMinor);
  }

  return {
    lines: pricedLines,
    subtotalMinor,
    discountMinor,
    shippingMinor,
    taxMinor: pricedLines.reduce((sum, line) => sum + line.taxMinor, 0),
    totalMinor: merchandiseMinor + shippingMinor,
    coupon: couponResult?.outcome ?? null,
    shipping: shipping ? { code: shipping.code, name: shipping.name } : null,
    freeShippingRemainingMinor,
  };
}

/** Apparel and footwear use the slab; bags, eyewear and other goods use the standard rate. */
export function taxClassForDepartment(departmentSlug: string | null | undefined, categorySlug: string): TaxClass {
  if (departmentSlug === "clothing" || departmentSlug === "footwear") return "APPAREL";
  if (categorySlug === "hats") return "APPAREL";
  return "STANDARD";
}
