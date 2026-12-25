import { describe, expect, it } from "vitest";
import { decodeHistoryCookie, encodeHistoryCookie, mergeHistories, pushView, RECENTLY_VIEWED_LIMIT } from "@/server/recently-viewed/history";
import { effectiveSort, hasActiveFilters, listingQueryString, parseListingParams } from "@/shared/listing";
import { discountPercent, formatCompactMoney, formatMoney } from "@/shared/money";
import { colorFamilyOf } from "@/shared/color-family";
import { addressSchema } from "@/shared/schemas/address";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("recently viewed", () => {
  it("moves a re-viewed product to the front without duplicating it", () => {
    let list = pushView([], id(1), 1);
    list = pushView(list, id(2), 2);
    list = pushView(list, id(1), 3);
    expect(list.map((entry) => entry.productId)).toEqual([id(1), id(2)]);
  });

  it("keeps only the latest ten", () => {
    let list: ReturnType<typeof pushView> = [];
    for (let n = 1; n <= 14; n += 1) list = pushView(list, id(n), n);
    expect(list).toHaveLength(RECENTLY_VIEWED_LIMIT);
    expect(list[0]?.productId).toBe(id(14));
    expect(list.at(-1)?.productId).toBe(id(5));
  });

  it("merges guest and account histories by true view time", () => {
    const account = [
      { productId: id(1), viewedAt: 100 },
      { productId: id(2), viewedAt: 50 },
    ];
    const guest = [
      { productId: id(3), viewedAt: 200 },
      { productId: id(2), viewedAt: 150 },
    ];
    expect(mergeHistories(guest, account).map((entry) => [entry.productId, entry.viewedAt])).toEqual([
      [id(3), 200],
      [id(2), 150],
      [id(1), 100],
    ]);
  });

  it("round-trips the cookie and rejects tampered input", () => {
    const list = [
      { productId: id(7), viewedAt: 1_700_000_000_000 },
      { productId: id(8), viewedAt: 1_600_000_000_000 },
    ];
    expect(decodeHistoryCookie(encodeHistoryCookie(list))).toEqual(list);
    expect(decodeHistoryCookie("not base64 json")).toEqual([]);
    expect(decodeHistoryCookie(Buffer.from(JSON.stringify([["<script>", 1]])).toString("base64url"))).toEqual([]);
    expect(decodeHistoryCookie("a".repeat(5_000))).toEqual([]);
  });
});

describe("listing URL codec", () => {
  it("parses repeated and comma-separated filters, deduplicated", () => {
    const params = parseListingParams(new URLSearchParams("category=T-Shirts&size=M&size=L,M&color=black&sort=price-asc&page=2"));
    expect(params.category).toBe("t-shirts");
    expect(params.size).toEqual(["M", "L"]);
    expect(params.sort).toBe("price-asc");
    expect(params.page).toBe(2);
    expect(hasActiveFilters(params)).toBe(true);
  });

  it("drops invalid values instead of failing the page", () => {
    const params = parseListingParams({ category: "../../etc", sort: "drop table", page: "-4", minPrice: "abc" });
    expect(params.category).toBeUndefined();
    expect(params.sort).toBeUndefined();
    expect(params.page).toBe(1);
    expect(params.minPrice).toBeUndefined();
  });

  it("serialises canonically so equivalent filters share a cache key", () => {
    const a = listingQueryString(parseListingParams(new URLSearchParams("size=L,M&color=black&category=jeans")));
    const b = listingQueryString(parseListingParams(new URLSearchParams("category=jeans&color=black&size=M&size=L")));
    expect(a).toBe(b);
    expect(a).toBe("?category=jeans&color=black&size=L%2CM");
  });

  it("defaults search pages to relevance and browse pages to featured", () => {
    expect(effectiveSort(parseListingParams({ q: "linen" }))).toBe("relevance");
    expect(effectiveSort(parseListingParams({}))).toBe("featured");
    expect(effectiveSort(parseListingParams({ sort: "relevance" }))).toBe("featured");
  });
});

describe("money and attributes", () => {
  it("formats integer minor units in INR", () => {
    expect(formatMoney(2_499_00)).toBe("₹2,499");
    expect(formatMoney(2_499_50)).toBe("₹2,499.50");
    expect(formatMoney(1_23_45_678_00)).toBe("₹1,23,45,678");
    expect(formatCompactMoney(1_25_000_00)).toBe("₹1.3L");
  });

  it("rounds discounts down so they are never overstated", () => {
    expect(discountPercent(2_999_00, 3_999_00)).toBe(25);
    expect(discountPercent(1_000_00, 1_000_00)).toBeNull();
    expect(discountPercent(1_000_00, null)).toBeNull();
  });

  it("derives colour families from names first, then hue", () => {
    expect(colorFamilyOf("Washed Black", "#2b2b2b")).toBe("black");
    expect(colorFamilyOf("Off White", "#f4f1ea")).toBe("white");
    expect(colorFamilyOf("Something", "#1f3a68")).toBe("navy");
  });

  it("validates Indian addresses", () => {
    const valid = { fullName: "Aarav Mehta", phone: "9876543210", line1: "42, 3rd Cross", city: "Bengaluru", state: "Karnataka", postalCode: "560038" };
    expect(addressSchema.safeParse(valid).success).toBe(true);
    // The form submits what the schema returned, so blank optional fields reach the server as null.
    expect(addressSchema.safeParse(addressSchema.parse({ ...valid, label: "", line2: "", landmark: "" })).success).toBe(true);
    expect(addressSchema.safeParse({ ...valid, postalCode: "060038" }).success).toBe(false);
    expect(addressSchema.safeParse({ ...valid, phone: "1234567890" }).success).toBe(false);
    expect(addressSchema.safeParse({ ...valid, state: "Atlantis" }).success).toBe(false);
  });
});
