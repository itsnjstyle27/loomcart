import { describe, expect, it } from "vitest";
import { allocate, evaluateCoupon, includedTax, priceOrder, taxClassForDepartment, taxRateBps, type CouponRule, type ShippingRule } from "@/server/pricing/pricing";

const standard: ShippingRule = { code: "STANDARD", name: "Standard delivery", priceMinor: 99_00, freeOverMinor: 2_999_00 };
const coupon = (overrides: Partial<CouponRule>): CouponRule => ({ code: "TEST", type: "PERCENTAGE", value: 10, maxDiscountMinor: null, minSubtotalMinor: 0, ...overrides });

describe("allocate (largest remainder)", () => {
  it("splits proportionally and always sums to the total", () => {
    expect(allocate(100, [1, 1, 1])).toEqual([34, 33, 33]);
    for (const [total, weights] of [
      [1_000, [3, 7]],
      [99_999, [12_345, 67_890, 1]],
      [1, [5, 5, 5]],
    ] as const) {
      const parts = allocate(total, [...weights]);
      expect(parts.reduce((sum, part) => sum + part, 0)).toBe(total);
      expect(parts.every((part) => Number.isInteger(part) && part >= 0)).toBe(true);
    }
  });

  it("returns zeros for a non-positive total or zero weights", () => {
    expect(allocate(0, [1, 2])).toEqual([0, 0]);
    expect(allocate(50, [0, 0])).toEqual([0, 0]);
  });
});

describe("GST (tax-inclusive prices)", () => {
  it("uses the 5% apparel slab up to ₹2,500 per piece and 18% above it", () => {
    expect(taxRateBps("APPAREL", 2_500_00)).toBe(500);
    expect(taxRateBps("APPAREL", 2_500_01)).toBe(1_800);
    expect(taxRateBps("STANDARD", 500_00)).toBe(1_800);
  });

  it("extracts the tax contained in an inclusive amount", () => {
    expect(includedTax(1_050_00, 500)).toBe(50_00);
    expect(includedTax(1_180_00, 1_800)).toBe(180_00);
  });

  it("classifies departments", () => {
    expect(taxClassForDepartment("clothing", "t-shirts")).toBe("APPAREL");
    expect(taxClassForDepartment("footwear", "sneakers")).toBe("APPAREL");
    expect(taxClassForDepartment("accessories", "hats")).toBe("APPAREL");
    expect(taxClassForDepartment("accessories", "bags")).toBe("STANDARD");
  });
});

describe("evaluateCoupon", () => {
  it("applies a capped percentage", () => {
    expect(evaluateCoupon(coupon({ value: 10, maxDiscountMinor: 1_000_00 }), 50_000_00).discountMinor).toBe(1_000_00);
    expect(evaluateCoupon(coupon({ value: 10 }), 3_333_33).discountMinor).toBe(333_33);
  });

  it("refuses below the minimum subtotal and explains why", () => {
    const result = evaluateCoupon(coupon({ minSubtotalMinor: 1_999_00 }), 1_000_00);
    expect(result.discountMinor).toBe(0);
    expect(result.outcome.applied).toBe(false);
    expect(result.outcome.reason).toBeTruthy();
  });

  it("never discounts more than the subtotal", () => {
    expect(evaluateCoupon(coupon({ type: "FIXED_AMOUNT", value: 5_000_00 }), 1_200_00).discountMinor).toBe(1_200_00);
  });

  it("clamps absurd percentages", () => {
    expect(evaluateCoupon(coupon({ value: 250 }), 1_000_00).discountMinor).toBe(900_00);
  });
});

describe("priceOrder", () => {
  const lines = [
    { key: "tee", unitPriceMinor: 1_790_00, quantity: 2, taxClass: "APPAREL" as const },
    { key: "bag", unitPriceMinor: 1_500_00, quantity: 1, taxClass: "STANDARD" as const },
  ];

  it("computes totals that reconcile line by line", () => {
    const order = priceOrder(lines, { shipping: standard });
    expect(order.subtotalMinor).toBe(5_080_00);
    expect(order.shippingMinor).toBe(0); // over the free-shipping threshold
    expect(order.totalMinor).toBe(order.subtotalMinor - order.discountMinor + order.shippingMinor);
    expect(order.lines.reduce((sum, line) => sum + line.totalMinor, 0)).toBe(order.subtotalMinor - order.discountMinor);
    expect(order.taxMinor).toBe(order.lines.reduce((sum, line) => sum + line.taxMinor, 0));
  });

  it("allocates a discount across lines without losing a paisa", () => {
    const order = priceOrder(lines, { coupon: coupon({ value: 10 }), shipping: standard });
    expect(order.discountMinor).toBe(508_00);
    expect(order.lines.reduce((sum, line) => sum + line.discountMinor, 0)).toBe(order.discountMinor);
    expect(order.totalMinor).toBe(4_572_00);
  });

  it("re-slabs a line when the discount takes a piece under the threshold", () => {
    const [line] = priceOrder([{ key: "jacket", unitPriceMinor: 2_600_00, quantity: 1, taxClass: "APPAREL" }], { coupon: coupon({ value: 10 }) }).lines;
    expect(line?.taxRateBps).toBe(500);
  });

  it("charges shipping below the threshold and reports what is left to unlock it", () => {
    const order = priceOrder([{ key: "cap", unitPriceMinor: 999_00, quantity: 1, taxClass: "APPAREL" }], { shipping: standard });
    expect(order.shippingMinor).toBe(99_00);
    expect(order.freeShippingRemainingMinor).toBe(2_000_00);
  });

  it("free-shipping coupons waive delivery without discounting goods", () => {
    const order = priceOrder([{ key: "cap", unitPriceMinor: 999_00, quantity: 1, taxClass: "APPAREL" }], { shipping: standard, coupon: coupon({ type: "FREE_SHIPPING", value: 0 }) });
    expect(order.shippingMinor).toBe(0);
    expect(order.discountMinor).toBe(0);
  });

  it("rejects fractional money and non-positive quantities", () => {
    expect(() => priceOrder([{ key: "x", unitPriceMinor: 10.5, quantity: 1, taxClass: "APPAREL" }])).toThrow();
    expect(() => priceOrder([{ key: "x", unitPriceMinor: 100, quantity: 0, taxClass: "APPAREL" }])).toThrow();
  });
});
