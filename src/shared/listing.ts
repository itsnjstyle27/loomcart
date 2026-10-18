import { z } from "zod";

/**
 * Product-listing state lives in the URL (shareable, back-button friendly, cacheable).
 * This module is the single codec between URLSearchParams and typed filters, used by the
 * server (query building) and the client (filter UI) so the two can never disagree.
 *
 *   /products?category=t-shirts&size=M&color=black&sort=price-asc
 */
export const sortOptions = [
  { value: "featured", label: "Featured" },
  { value: "newest", label: "Newest" },
  { value: "price-asc", label: "Price: low to high" },
  { value: "price-desc", label: "Price: high to low" },
  { value: "rating", label: "Top rated" },
  { value: "relevance", label: "Best match" },
] as const;

export type SortValue = (typeof sortOptions)[number]["value"];

export const priceBands = [
  { value: "0-1500", label: "Under ₹1,500", min: 0, max: 1500 },
  { value: "1500-3000", label: "₹1,500 – ₹3,000", min: 1500, max: 3000 },
  { value: "3000-5000", label: "₹3,000 – ₹5,000", min: 3000, max: 5000 },
  { value: "5000-", label: "₹5,000 and above", min: 5000, max: null },
] as const;

export const PAGE_SIZE = 24;

const list = z
  .union([z.string(), z.array(z.string())])
  .optional()
  .transform((value) => {
    // Repeated keys and comma lists may be mixed (`size=M&size=L,XL`); flatten both.
    const raw = (Array.isArray(value) ? value : value ? [value] : []).flatMap((item) => item.split(","));
    return [...new Set(raw.map((item) => item.trim()).filter((item) => item.length > 0 && item.length <= 60))].slice(0, 20);
  });

const slug = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9-]{1,120}$/)
  .optional()
  .catch(undefined);

const intInRange = (min: number, max: number) =>
  z.coerce.number().int().min(min).max(max).optional().catch(undefined);

export const listingSchema = z.object({
  q: z.string().trim().max(100).optional().catch(undefined).transform((value) => (value ? value : undefined)),
  category: slug,
  collection: slug,
  brand: list,
  color: list,
  size: list,
  style: list,
  for: z.enum(["women", "men"]).optional().catch(undefined),
  minPrice: intInRange(0, 1_000_000),
  maxPrice: intInRange(0, 1_000_000),
  sale: z
    .enum(["1", "true"])
    .optional()
    .catch(undefined)
    .transform((value) => Boolean(value)),
  sort: z.enum(sortOptions.map((option) => option.value) as [SortValue, ...SortValue[]]).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(500).default(1).catch(1),
});

export type ListingParams = z.infer<typeof listingSchema>;

type SearchParamsInput = Record<string, string | string[] | undefined> | URLSearchParams;

export function parseListingParams(input: SearchParamsInput): ListingParams {
  const record: Record<string, string | string[] | undefined> = {};
  if (input instanceof URLSearchParams) {
    for (const key of new Set(input.keys())) {
      const values = input.getAll(key);
      record[key] = values.length > 1 ? values : values[0];
    }
  } else {
    Object.assign(record, input);
  }
  return listingSchema.parse(record);
}

export function effectiveSort(params: ListingParams): SortValue {
  if (params.sort) return params.sort === "relevance" && !params.q ? "featured" : params.sort;
  return params.q ? "relevance" : "featured";
}

/** Serialize back to a canonical query string (stable key order → better cache hits). */
export function listingQueryString(params: Partial<ListingParams>): string {
  const search = new URLSearchParams();
  const set = (key: string, value: string | number | undefined | null) => {
    if (value !== undefined && value !== null && value !== "") search.set(key, String(value));
  };
  set("q", params.q);
  set("category", params.category);
  set("collection", params.collection);
  for (const key of ["brand", "color", "size", "style"] as const) {
    const values = params[key];
    if (values && values.length > 0) search.set(key, [...values].sort().join(","));
  }
  set("for", params.for);
  set("minPrice", params.minPrice);
  set("maxPrice", params.maxPrice);
  if (params.sale) search.set("sale", "1");
  if (params.sort && params.sort !== "featured") set("sort", params.sort);
  if (params.page && params.page > 1) set("page", params.page);
  const query = search.toString();
  return query ? `?${query}` : "";
}

export function hasActiveFilters(params: ListingParams): boolean {
  return Boolean(
    params.brand.length ||
      params.color.length ||
      params.size.length ||
      params.style.length ||
      params.for ||
      params.minPrice !== undefined ||
      params.maxPrice !== undefined ||
      params.sale,
  );
}
