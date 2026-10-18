/**
 * Catalog DTOs. These are what crosses the server → client boundary: plain, serializable,
 * and deliberately narrower than the database rows (no cost data, no exact stock counts).
 */
export type StockLevel = "in_stock" | "low" | "out";

export type ImageRef = { url: string; alt: string; colorName?: string | null };

export type ProductCard = {
  id: string;
  slug: string;
  name: string;
  brand: { name: string; slug: string };
  category: { name: string; slug: string; parentSlug: string | null };
  gender: "WOMEN" | "MEN" | "UNISEX";
  style: string;
  priceMinor: number;
  compareAtPriceMinor: number | null;
  currency: string;
  image: ImageRef | null;
  hoverImage: ImageRef | null;
  colors: { name: string; hex: string; family: string }[];
  sizes: string[];
  inStock: boolean;
  isNew: boolean;
  ratingAverage: number | null;
  ratingCount: number;
};

export type VariantDTO = {
  id: string;
  sku: string;
  colorName: string;
  colorHex: string;
  size: string;
  priceMinor: number;
  stockLevel: StockLevel;
  /** Max a shopper can add (min(available, 10)); exact counts are not exposed. */
  maxQuantity: number;
  /** Shown only for low stock ("Only 3 left"). */
  lowStockCount: number | null;
  imageUrl: string | null;
};

export type ProductDetail = ProductCard & {
  description: string;
  material: string;
  careInstructions: string;
  fit: string | null;
  tags: string[];
  sizeChart: "TOPS" | "BOTTOMS" | "FOOTWEAR" | "ONE_SIZE";
  images: ImageRef[];
  variants: VariantDTO[];
  categoryPath: { name: string; slug: string }[];
  publishedAt: string | null;
};

export type ReviewDTO = {
  id: string;
  rating: number;
  title: string;
  body: string;
  fitFeedback: string | null;
  authorName: string;
  isVerifiedPurchase: boolean;
  createdAt: string;
};

export type ReviewSummary = {
  average: number | null;
  count: number;
  distribution: Record<1 | 2 | 3 | 4 | 5, number>;
  fit: { small: number; true: number; large: number };
};

export type FacetOption = { value: string; label: string; count: number; swatch?: string };

export type Facets = {
  categories: FacetOption[];
  brands: FacetOption[];
  colors: FacetOption[];
  sizes: FacetOption[];
  styles: FacetOption[];
  price: { min: number; max: number };
};

export type ListingResult = {
  items: ProductCard[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
};

export type NavCategory = { slug: string; name: string; imageUrl: string | null; children: { slug: string; name: string; imageUrl: string | null }[] };

export type CollectionSummary = {
  slug: string;
  title: string;
  eyebrow: string | null;
  description: string | null;
  imageUrl: string | null;
  productCount: number;
};

export type SearchSuggestion =
  | { kind: "product"; label: string; href: string; imageUrl: string | null; priceMinor: number }
  | { kind: "category"; label: string; href: string }
  | { kind: "brand"; label: string; href: string };
