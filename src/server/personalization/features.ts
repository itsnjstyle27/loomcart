/**
 * Content features. Each product becomes a sparse vector over interpretable keys
 * ("cat:cargo-pants", "style:streetwear", "color:black"). Users get a vector over the same
 * keys (their preference profile), so relevance is a cosine similarity and every
 * recommendation can be explained by the keys that contributed most.
 *
 * Weights encode how strongly an attribute expresses taste: the leaf category and style
 * say more than a tag or the department.
 */
export type FeatureVector = Map<string, number>;

export type ProductAttributes = {
  id: string;
  categorySlug: string;
  departmentSlug: string | null;
  brandSlug: string;
  style: string;
  fit: string | null;
  gender: string;
  priceMinor: number;
  tags: string[];
  colorFamilies: string[];
};

export const featureWeights = {
  category: 1.0,
  style: 0.9,
  brand: 0.7,
  fit: 0.55,
  color: 0.5,
  priceBand: 0.4,
  department: 0.35,
  gender: 0.25,
  tag: 0.22,
} as const;

/** Log-spaced price bands in rupees: taste in price is relative, not linear. */
const priceBandEdges = [1_500, 3_000, 5_000, 8_000];

export function priceBand(priceMinor: number): string {
  const rupees = priceMinor / 100;
  const index = priceBandEdges.findIndex((edge) => rupees < edge);
  return index === -1 ? `${priceBandEdges.length}` : `${index}`;
}

export type FeatureGroup = "category" | "style" | "brand" | "fit" | "color" | "price" | "department" | "gender" | "tag" | "keyword";

export function featureGroup(key: string): FeatureGroup {
  const prefix = key.slice(0, key.indexOf(":"));
  switch (prefix) {
    case "cat":
      return "category";
    case "dept":
      return "department";
    case "price":
      return "price";
    case "kw":
      return "keyword";
    default:
      return prefix as FeatureGroup;
  }
}

/**
 * @param focusColor When an event names the colour the shopper picked, that colour carries
 *   the full colour weight instead of being spread across every colourway.
 */
export function productFeatures(product: ProductAttributes, focusColor?: string): FeatureVector {
  const vector: FeatureVector = new Map();
  const add = (key: string, weight: number) => vector.set(key, (vector.get(key) ?? 0) + weight);
  add(`cat:${product.categorySlug}`, featureWeights.category);
  if (product.departmentSlug) add(`dept:${product.departmentSlug}`, featureWeights.department);
  add(`brand:${product.brandSlug}`, featureWeights.brand);
  add(`style:${product.style}`, featureWeights.style);
  if (product.fit) add(`fit:${product.fit}`, featureWeights.fit);
  add(`gender:${product.gender.toLowerCase()}`, featureWeights.gender);
  add(`price:${priceBand(product.priceMinor)}`, featureWeights.priceBand);
  const colors = focusColor ? [focusColor] : [...new Set(product.colorFamilies)];
  for (const color of colors) add(`color:${color}`, featureWeights.color / colors.length);
  for (const tag of product.tags.slice(0, 6)) add(`tag:${tag.toLowerCase()}`, featureWeights.tag);
  return vector;
}

/** Search queries contribute keyword features that match product tags/categories. */
export function queryFeatures(query: string): FeatureVector {
  const vector: FeatureVector = new Map();
  for (const token of query.toLowerCase().match(/[a-z]{3,}/g)?.slice(0, 5) ?? []) {
    const singular = token.endsWith("s") && token.length > 4 ? token.slice(0, -1) : token;
    vector.set(`tag:${singular}`, featureWeights.tag * 2);
    vector.set(`tag:${token}`, featureWeights.tag * 2);
  }
  return vector;
}

export function norm(vector: FeatureVector): number {
  let sum = 0;
  for (const value of vector.values()) sum += value * value;
  return Math.sqrt(sum);
}

/** Cosine similarity over the positive parts of two sparse vectors (0..1). */
export function cosine(a: FeatureVector, b: FeatureVector): number {
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (const [key, value] of small) {
    const other = large.get(key);
    if (other !== undefined && value > 0 && other > 0) dot += value * other;
  }
  for (const value of a.values()) if (value > 0) normA += value * value;
  for (const value of b.values()) if (value > 0) normB += value * value;
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Outfit slots: items in different slots that share a style complement each other
 * (cargo pants → oversized tee → chunky sneakers).
 */
const slotByCategory: Record<string, string> = {
  "t-shirts": "top",
  shirts: "top",
  knitwear: "top",
  "hoodies-sweatshirts": "top",
  dresses: "dress",
  jeans: "bottom",
  trousers: "bottom",
  "cargo-pants": "bottom",
  "jackets-coats": "outer",
  blazers: "outer",
  sneakers: "shoes",
  boots: "shoes",
  "loafers-sandals": "shoes",
  bags: "accessory",
  hats: "accessory",
  "small-accessories": "accessory",
};

export function outfitSlot(categorySlug: string): string {
  return slotByCategory[categorySlug] ?? "other";
}
