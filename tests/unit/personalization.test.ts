import { describe, expect, it } from "vitest";
import { applySignal, asOf, confidence, decayFactor, emptyProfile, fold, HALF_LIFE_DAYS, summarize, type Signal } from "@/server/personalization/profile";
import { cosine, productFeatures, type ProductAttributes } from "@/server/personalization/features";
import { explorationSlots, interleave, mmrRerank, seededUnit } from "@/server/personalization/engine/diversity";
import { ContentBasedStrategy, genderFit } from "@/server/personalization/engine/content-v1";
import { PopularityStrategy } from "@/server/personalization/engine/popularity";
import { assignStrategy, parseExperiment } from "@/server/personalization/engine/registry";
import type { Candidate, Interactions, RecommendationContext } from "@/server/personalization/engine/types";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 9, 9);

function product(id: string, overrides: Partial<ProductAttributes> = {}): ProductAttributes {
  return { id, categorySlug: "t-shirts", departmentSlug: "clothing", brandSlug: "raw-signal", style: "streetwear", fit: "oversized", gender: "UNISEX", priceMinor: 1_790_00, tags: [], colorFamilies: ["black"], ...overrides };
}

function candidate(id: string, overrides: Partial<Candidate> = {}): Candidate {
  return { ...product(id), name: id, brandName: "Brand", categoryName: "T-Shirts", popularity: 0.3, trending: 0.2, ageDays: 60, sizesInStock: ["M", "L"], ...overrides };
}

function interactions(overrides: Partial<Interactions> = {}): Interactions {
  return { purchased: new Set(), wishlisted: new Set(), inCart: new Set(), recentViews: new Map(), unclickedImpressions: new Map(), names: new Map(), interacted: new Map(), ...overrides };
}

const streetTee = product("tee", { categorySlug: "t-shirts", style: "streetwear" });
const cargo = product("cargo", { categorySlug: "cargo-pants", style: "streetwear", brandSlug: "fieldnote" });
const signals: Signal[] = [
  { type: "PRODUCT_VIEW", at: NOW - 10 * DAY, product: streetTee },
  { type: "PRODUCT_VIEW", at: NOW - 9 * DAY, product: cargo },
  { type: "WISHLIST_ADD", at: NOW - 5 * DAY, product: streetTee, color: "black" },
  { type: "CART_ADD", at: NOW - 3 * DAY, product: cargo, size: "32" },
  { type: "PURCHASE", at: NOW - 2 * DAY, product: cargo, size: "32" },
];

describe("preference profile", () => {
  it("halves a signal's weight every half-life", () => {
    expect(decayFactor(0, HALF_LIFE_DAYS * DAY)).toBeCloseTo(0.5, 10);
    expect(decayFactor(0, 2 * HALF_LIFE_DAYS * DAY)).toBeCloseTo(0.25, 10);
    expect(decayFactor(10, 5)).toBe(1); // never amplifies
  });

  it("incremental updates equal a full rebuild (same fold)", () => {
    const incremental = asOf(
      signals.reduce((state, signal) => applySignal(state, signal), emptyProfile(signals[0]!.at)),
      NOW,
    );
    const rebuilt = fold([...signals].reverse(), NOW);
    expect(Object.keys(incremental.weights).sort()).toEqual(Object.keys(rebuilt.weights).sort());
    for (const [key, value] of Object.entries(rebuilt.weights)) expect(incremental.weights[key]).toBeCloseTo(value, 9);
    expect(incremental.signalMass).toBeCloseTo(rebuilt.signalMass, 9);
  });

  it("weights purchases above views and treats removals as negative evidence", () => {
    const viewed = fold([{ type: "PRODUCT_VIEW", at: NOW, product: cargo }], NOW);
    const bought = fold([{ type: "PURCHASE", at: NOW, product: cargo }], NOW);
    expect(bought.weights["cat:cargo-pants"]).toBeGreaterThan(viewed.weights["cat:cargo-pants"]!);
    const removed = fold([{ type: "WISHLIST_REMOVE", at: NOW, product: product("dress", { categorySlug: "dresses", style: "romantic" }) }], NOW);
    expect(removed.weights["cat:dresses"]).toBeLessThan(0);
    expect(removed.signalMass).toBe(0);
  });

  it("lets recent behaviour outweigh stale behaviour", () => {
    const state = fold(
      [
        { type: "PURCHASE", at: NOW - 120 * DAY, product: product("suit", { categorySlug: "blazers", style: "tailored" }) },
        { type: "CART_ADD", at: NOW - 1 * DAY, product: cargo },
      ],
      NOW,
    );
    expect(state.weights["style:streetwear"]!).toBeGreaterThan(state.weights["style:tailored"]!);
  });

  it("summarises preferences and a price centre in whole rupees", () => {
    const summary = summarize(fold(signals, NOW));
    expect(summary.topStyles[0]).toBe("streetwear");
    expect(summary.topCategories).toContain("cargo-pants");
    expect(summary.topSizes).toEqual(["32"]);
    expect(summary.priceCenterMinor! % 100).toBe(0);
  });

  it("grows confidence smoothly with signal mass", () => {
    expect(confidence({ signalMass: 0 })).toBe(0);
    expect(confidence({ signalMass: 9 })).toBeCloseTo(1 - Math.exp(-1), 10);
    expect(confidence({ signalMass: 100 })).toBeLessThan(1);
  });
});

describe("content features and diversity", () => {
  it("scores identical products 1 and unrelated ones low", () => {
    expect(cosine(productFeatures(streetTee), productFeatures(streetTee))).toBeCloseTo(1, 10);
    const dress = product("dress", { categorySlug: "dresses", departmentSlug: "clothing", brandSlug: "paloma-row", style: "romantic", fit: "regular", gender: "WOMEN", priceMinor: 5_990_00, colorFamilies: ["pink"] });
    expect(cosine(productFeatures(streetTee), productFeatures(dress))).toBeLessThan(0.2);
  });

  const rankable = (index: number, sameUntil: number) => {
    const same = index < sameUntil;
    const brand = same ? "same-brand" : `brand-${index}`;
    const category = same ? "t-shirts" : `cat-${index}`;
    return { productId: `p${index}`, score: 1 - index * 0.01, brand, category, vector: productFeatures(product(`p${index}`, { brandSlug: brand, categorySlug: category })) };
  };

  it("MMR caps brands and categories while keeping the best item first", () => {
    const ranked = mmrRerank(Array.from({ length: 12 }, (_, index) => rankable(index, 6)), { limit: 8 });
    expect(ranked[0]?.productId).toBe("p0");
    expect(ranked).toHaveLength(8);
    expect(ranked.filter((item) => item.brand === "same-brand").length).toBeLessThanOrEqual(3);
    expect(new Set(ranked.map((item) => item.productId)).size).toBe(ranked.length);
  });

  it("relaxes the caps rather than return a short rail", () => {
    const ranked = mmrRerank(Array.from({ length: 6 }, (_, index) => rankable(index, 6)), { limit: 5 });
    expect(ranked).toHaveLength(5);
  });

  it("reserves ~20% exploration slots, never the first", () => {
    expect(explorationSlots(10)).toEqual([4, 9]);
    expect(explorationSlots(4)).toEqual([]);
    expect(interleave(["a", "b", "c"], ["X"], [1], 4)).toEqual(["a", "X", "b", "c"]);
  });

  it("is deterministic for tie-breaking", () => {
    expect(seededUnit("seed:abc")).toBe(seededUnit("seed:abc"));
    expect(seededUnit("seed:abc")).not.toBe(seededUnit("seed:abd"));
  });
});

describe("content-v1 strategy", () => {
  const strategy = new ContentBasedStrategy();
  const pool: Candidate[] = [
    candidate("hoodie", { categorySlug: "hoodies", style: "streetwear", brandSlug: "raw-signal", categoryName: "Hoodies", popularity: 0.4 }),
    candidate("parachute", { categorySlug: "cargo-pants", style: "streetwear", brandSlug: "stride-lab", categoryName: "Cargo pants" }),
    candidate("chunky", { categorySlug: "sneakers", departmentSlug: "footwear", style: "streetwear", brandSlug: "stride-lab", categoryName: "Sneakers" }),
    candidate("blazer", { categorySlug: "blazers", style: "tailored", brandSlug: "kiln-and-co", fit: "slim", categoryName: "Blazers", popularity: 0.9, priceMinor: 8_990_00, colorFamilies: ["navy"] }),
    candidate("dress", { categorySlug: "dresses", style: "romantic", brandSlug: "paloma-row", gender: "WOMEN", categoryName: "Dresses", popularity: 0.95, priceMinor: 4_990_00, colorFamilies: ["pink"] }),
    candidate("cargo", { categorySlug: "cargo-pants", style: "streetwear", brandSlug: "fieldnote", categoryName: "Cargo pants" }),
    candidate("tee", { categorySlug: "t-shirts", style: "streetwear", categoryName: "T-Shirts" }),
  ];
  const context = (overrides: Partial<RecommendationContext> = {}): RecommendationContext => ({
    surface: "HOME",
    profile: fold([...signals, ...Array.from({ length: 6 }, (_, index) => ({ type: "PRODUCT_VIEW" as const, at: NOW - index * DAY, product: product(`m${index}`, { gender: "MEN" }) }))], NOW),
    interactions: interactions({ purchased: new Set(["cargo"]), wishlisted: new Set(["tee"]), interacted: new Map([["cargo", cargo], ["tee", streetTee]]), names: new Map([["tee", "Boxy Heavyweight Tee"], ["cargo", "Utility Cargo Pants"]]) }),
    anchors: [],
    seed: "user-1:2026-10-09",
    now: NOW,
    ...overrides,
  });

  it("ranks the shopper's style first and never recommends what they bought", () => {
    const results = strategy.recommend(context(), pool, 5);
    expect(results.map((result) => result.productId)).not.toContain("cargo");
    expect(["hoodie", "parachute", "chunky"]).toContain(results[0]?.productId);
    const rank = (id: string) => results.findIndex((result) => result.productId === id);
    expect(rank("dress") === -1 || rank("dress") > rank("hoodie")).toBe(true);
  });

  it("explains every pick in plain words without leaking scores", () => {
    for (const result of strategy.recommend(context(), pool, 5)) {
      expect(result.explanation.length).toBeGreaterThan(5);
      expect(result.explanation).not.toMatch(/\d\.\d|score/i);
      expect(result.algorithmVersion).toBe("content-v1");
    }
  });

  it("is stable for the same subject and day", () => {
    expect(strategy.recommend(context(), pool, 5)).toEqual(strategy.recommend(context(), pool, 5));
  });

  it("falls back to popularity and freshness on cold start", () => {
    const results = strategy.recommend(context({ profile: emptyProfile(NOW), interactions: interactions() }), pool, 3);
    expect(results[0]?.productId).toBe("dress"); // most popular
    expect(results.every((result) => ["TRENDING", "NEW_ARRIVAL"].includes(result.reason))).toBe(true);
  });

  it("excludes the anchor product on a product page", () => {
    const results = strategy.recommend(context({ surface: "PRODUCT", anchors: [product("hoodie", { categorySlug: "hoodies" })] }), pool, 4);
    expect(results.map((result) => result.productId)).not.toContain("hoodie");
    expect(results.every((result) => result.reason === "SIMILAR_TO_VIEWED_PRODUCT")).toBe(true);
  });

  it("learns audience fit from behaviour, not declared attributes", () => {
    expect(genderFit({ "gender:men": 5, "gender:unisex": 3 }, "WOMEN")).toBeLessThan(1);
    expect(genderFit({ "gender:men": 5 }, "UNISEX")).toBe(1);
    expect(genderFit({}, "WOMEN")).toBe(1);
  });
});

describe("experiment assignment", () => {
  it("parses arms and ignores unknown strategies", () => {
    expect(parseExperiment("content-v1:80,popularity-v1:20,nope:50")).toEqual([
      { version: "content-v1", share: 80 },
      { version: "popularity-v1", share: 20 },
    ]);
    expect(parseExperiment(undefined)).toEqual([{ version: "content-v1", share: 100 }]);
  });

  it("assigns each subject a sticky arm, split roughly by share", () => {
    const config = "content-v1:50,popularity-v1:50";
    expect(assignStrategy("visitor-42", config).version).toBe(assignStrategy("visitor-42", config).version);
    const versions = Array.from({ length: 2_000 }, (_, index) => assignStrategy(`visitor-${index}`, config).version);
    const share = versions.filter((version) => version === "content-v1").length / versions.length;
    expect(share).toBeGreaterThan(0.44);
    expect(share).toBeLessThan(0.56);
  });

  it("popularity-v1 ranks by demand and labels it honestly", () => {
    const results = new PopularityStrategy().recommend(context(), pool, 3);
    expect(results.every((result) => result.algorithmVersion === "popularity-v1")).toBe(true);
    expect(results.map((result) => result.productId)).not.toContain("cargo");
  });

  function context(): RecommendationContext {
    return { surface: "HOME", profile: emptyProfile(NOW), interactions: interactions({ purchased: new Set(["cargo"]) }), anchors: [], seed: "s", now: NOW };
  }
  const pool = [candidate("a", { popularity: 0.9 }), candidate("b", { popularity: 0.5 }), candidate("cargo", { popularity: 1 }), candidate("c", { popularity: 0.1 })];
});
