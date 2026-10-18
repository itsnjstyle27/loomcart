import type { StockLevel } from "@/shared/types/catalog";

export type CartLineIssue = "UNAVAILABLE" | "OUT_OF_STOCK" | "INSUFFICIENT_STOCK";

export type CartLineDTO = {
  id: string;
  productId: string;
  variantId: string;
  slug: string;
  name: string;
  brand: string;
  imageUrl: string | null;
  colorName: string;
  colorHex: string;
  size: string;
  quantity: number;
  unitPriceMinor: number;
  compareAtPriceMinor: number | null;
  lineTotalMinor: number;
  maxQuantity: number;
  stockLevel: StockLevel;
  issue: CartLineIssue | null;
  /** Set when the live price differs from the price shown when the line was added. */
  previousPriceMinor: number | null;
};

export type CartTotalsDTO = {
  subtotalMinor: number;
  discountMinor: number;
  shippingMinor: number;
  taxMinor: number;
  totalMinor: number;
  freeShippingThresholdMinor: number | null;
  freeShippingRemainingMinor: number | null;
};

export type CartDTO = {
  id: string | null;
  itemCount: number;
  lines: CartLineDTO[];
  totals: CartTotalsDTO;
  coupon: { code: string; applied: boolean; message: string | null } | null;
  hasIssues: boolean;
};

export const emptyCart: CartDTO = {
  id: null,
  itemCount: 0,
  lines: [],
  totals: { subtotalMinor: 0, discountMinor: 0, shippingMinor: 0, taxMinor: 0, totalMinor: 0, freeShippingThresholdMinor: null, freeShippingRemainingMinor: null },
  coupon: null,
  hasIssues: false,
};

export type ShippingMethodDTO = {
  code: string;
  name: string;
  description: string;
  priceMinor: number;
  freeOverMinor: number | null;
  minDays: number;
  maxDays: number;
};

export type AddressDTO = {
  id: string;
  label: string | null;
  fullName: string;
  phone: string;
  line1: string;
  line2: string | null;
  landmark: string | null;
  city: string;
  state: string;
  postalCode: string;
  countryCode: string;
  isDefault: boolean;
};

export type OrderStatusDTO =
  | "PENDING_PAYMENT"
  | "PAID"
  | "PROCESSING"
  | "SHIPPED"
  | "DELIVERED"
  | "CANCELLED"
  | "EXPIRED"
  | "REFUND_PENDING"
  | "REFUNDED";
