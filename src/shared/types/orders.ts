import type { OrderStatusDTO } from "@/shared/types/commerce";

export type ShippingAddressSnapshot = {
  fullName: string;
  phone: string;
  line1: string;
  line2: string | null;
  landmark: string | null;
  city: string;
  state: string;
  postalCode: string;
  countryCode: string;
};

export type OrderSummaryDTO = {
  id: string;
  orderNumber: string;
  status: OrderStatusDTO;
  statusLabel: string;
  placedAt: string;
  totalMinor: number;
  itemCount: number;
  previewImages: string[];
};

export type OrderItemDTO = {
  id: string;
  productName: string;
  productSlug: string;
  brandName: string;
  sku: string;
  colorName: string;
  size: string;
  imageUrl: string | null;
  unitPriceMinor: number;
  quantity: number;
  lineSubtotalMinor: number;
  discountMinor: number;
  taxRateBps: number;
  taxMinor: number;
  lineTotalMinor: number;
};

export type OrderDetailDTO = OrderSummaryDTO & {
  subtotalMinor: number;
  discountMinor: number;
  shippingMinor: number;
  taxMinor: number;
  couponCode: string | null;
  shippingMethodName: string;
  shippingAddress: ShippingAddressSnapshot;
  customerEmail: string;
  customerName: string;
  items: OrderItemDTO[];
  payment: { status: string; method: string | null; instrumentLabel: string | null; provider: string; capturedAt: string | null } | null;
  refunds: { amountMinor: number; status: string; reason: string; createdAt: string }[];
  timeline: { status: OrderStatusDTO; label: string; note: string | null; at: string }[];
  tracking: { carrier: string; number: string } | null;
  canCancel: boolean;
  canPay: boolean;
  reservationExpiresAt: string | null;
  paidAt: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
};
