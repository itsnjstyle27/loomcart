import type { PaymentMethod, PaymentProvider } from "@/generated/prisma/enums";

/**
 * Payment gateway port. PaymentService talks only to this interface; Razorpay and the local
 * mock are adapters. The mock exists so the whole checkout (including webhook processing)
 * runs offline in development and E2E tests; it is refused in production by env validation.
 */
export type GatewayPaymentStatus = "created" | "authorized" | "captured" | "refunded" | "failed";

export type GatewayPayment = {
  id: string;
  orderId: string;
  status: GatewayPaymentStatus;
  amountMinor: number;
  currency: string;
  method: PaymentMethod;
  /** Display-safe instrument description ("Visa •••• 1111", "UPI", "HDFC"). */
  instrumentLabel: string | null;
  errorCode: string | null;
  errorDescription: string | null;
};

export type CheckoutConfig = {
  provider: "razorpay" | "mock";
  keyId: string;
  providerOrderId: string;
  amountMinor: number;
  currency: string;
};

export interface PaymentGateway {
  readonly provider: PaymentProvider;
  /** Publishable key sent to the browser (never the secret). */
  readonly publicKey: string;
  createOrder(input: { amountMinor: number; currency: string; receipt: string; notes: Record<string, string> }): Promise<{ providerOrderId: string }>;
  verifyCheckoutSignature(storedProviderOrderId: string, providerPaymentId: string, signature: string): boolean;
  verifyWebhookSignature(rawBody: string, signature: string | null): boolean;
  fetchPayment(providerPaymentId: string): Promise<GatewayPayment>;
  fetchOrderPayments(providerOrderId: string): Promise<GatewayPayment[]>;
  capturePayment(providerPaymentId: string, amountMinor: number, currency: string): Promise<GatewayPayment>;
  refund(providerPaymentId: string, amountMinor: number, notes: Record<string, string>): Promise<{ providerRefundId: string; status: "pending" | "processed" | "failed" }>;
}

export function mapMethod(method: string | null | undefined): PaymentMethod {
  switch (method) {
    case "card":
      return "CARD";
    case "upi":
      return "UPI";
    case "netbanking":
      return "NETBANKING";
    case "wallet":
      return "WALLET";
    case "emi":
      return "EMI";
    default:
      return "OTHER";
  }
}

let gateways: Partial<Record<PaymentProvider, PaymentGateway>> = {};

export async function getGateway(provider?: PaymentProvider): Promise<PaymentGateway> {
  const { getEnv } = await import("@/server/config/env");
  const env = getEnv();
  const resolved: PaymentProvider = provider ?? (env.paymentProvider === "razorpay" ? "RAZORPAY" : "MOCK");
  if (gateways[resolved]) return gateways[resolved];
  if (resolved === "RAZORPAY") {
    const { RazorpayGateway } = await import("@/server/payments/razorpay.gateway");
    if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) throw new Error("Razorpay is not configured.");
    gateways[resolved] = new RazorpayGateway(env.RAZORPAY_KEY_ID, env.RAZORPAY_KEY_SECRET, env.RAZORPAY_WEBHOOK_SECRET ?? "");
  } else {
    if (env.isProduction && !env.UNSAFE_ALLOW_MOCK_PAYMENTS) throw new Error("Mock payments are disabled in production.");
    const { MockGateway } = await import("@/server/payments/mock.gateway");
    gateways[resolved] = new MockGateway(env.MOCK_PAYMENT_SECRET ?? "");
  }
  return gateways[resolved];
}

export function resetGatewaysForTests() {
  gateways = {};
}
