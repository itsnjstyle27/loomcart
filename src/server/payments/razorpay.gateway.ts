import Razorpay from "razorpay";
import { PaymentError } from "@/server/errors";
import { mapMethod, type GatewayPayment, type PaymentGateway } from "@/server/payments/gateway";
import { verifyCheckoutSignature, verifyWebhookSignature } from "@/server/payments/signatures";

type RazorpayPaymentEntity = {
  id: string;
  order_id: string;
  status: GatewayPayment["status"];
  amount: number | string;
  currency: string;
  method: string;
  bank?: string | null;
  wallet?: string | null;
  vpa?: string | null;
  card?: { network?: string; last4?: string } | null;
  error_code?: string | null;
  error_description?: string | null;
};

/** Display-safe label only: card network + last four, or the payment method/bank name. */
function instrumentLabel(entity: RazorpayPaymentEntity): string | null {
  if (entity.method === "card" && entity.card?.last4) return `${entity.card.network ?? "Card"} •••• ${entity.card.last4}`;
  if (entity.method === "upi") return "UPI";
  if (entity.method === "netbanking" && entity.bank) return `Netbanking · ${entity.bank}`;
  if (entity.method === "wallet" && entity.wallet) return `Wallet · ${entity.wallet}`;
  return entity.method ? entity.method.toUpperCase() : null;
}

export function fromRazorpayEntity(entity: RazorpayPaymentEntity): GatewayPayment {
  return {
    id: entity.id,
    orderId: entity.order_id,
    status: entity.status,
    amountMinor: Number(entity.amount),
    currency: entity.currency,
    method: mapMethod(entity.method),
    instrumentLabel: instrumentLabel(entity),
    errorCode: entity.error_code ?? null,
    errorDescription: entity.error_description ?? null,
  };
}

/** Razorpay Orders API + Standard Checkout (cards, UPI, netbanking, wallets). */
export class RazorpayGateway implements PaymentGateway {
  readonly provider = "RAZORPAY" as const;
  private readonly client: Razorpay;

  constructor(
    readonly publicKey: string,
    private readonly keySecret: string,
    private readonly webhookSecret: string,
  ) {
    this.client = new Razorpay({ key_id: publicKey, key_secret: keySecret });
  }

  private async call<T>(operation: string, fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      const description = (error as { error?: { description?: string } })?.error?.description;
      throw new PaymentError(`The payment provider could not ${operation}. Please try again.`, { provider: "razorpay", description }, { cause: error });
    }
  }

  async createOrder(input: { amountMinor: number; currency: string; receipt: string; notes: Record<string, string> }) {
    const order = await this.call("create the payment", () =>
      this.client.orders.create({ amount: input.amountMinor, currency: input.currency, receipt: input.receipt.slice(0, 40), notes: input.notes }),
    );
    return { providerOrderId: order.id };
  }

  verifyCheckoutSignature(storedProviderOrderId: string, providerPaymentId: string, signature: string) {
    return verifyCheckoutSignature(this.keySecret, storedProviderOrderId, providerPaymentId, signature);
  }

  verifyWebhookSignature(rawBody: string, signature: string | null) {
    return verifyWebhookSignature(this.webhookSecret, rawBody, signature);
  }

  async fetchPayment(providerPaymentId: string) {
    const payment = await this.call("look up the payment", () => this.client.payments.fetch(providerPaymentId));
    return fromRazorpayEntity(payment as unknown as RazorpayPaymentEntity);
  }

  async fetchOrderPayments(providerOrderId: string) {
    const result = await this.call("look up the payments", () => this.client.orders.fetchPayments(providerOrderId));
    return result.items.map((item) => fromRazorpayEntity(item as unknown as RazorpayPaymentEntity));
  }

  async capturePayment(providerPaymentId: string, amountMinor: number, currency: string) {
    try {
      const payment = await this.call("capture the payment", () => this.client.payments.capture(providerPaymentId, amountMinor, currency));
      return fromRazorpayEntity(payment as unknown as RazorpayPaymentEntity);
    } catch (error) {
      // Razorpay rejects a second capture; the webhook and the browser callback can race here.
      const current = await this.fetchPayment(providerPaymentId);
      if (current.status === "captured") return current;
      throw error;
    }
  }

  async refund(providerPaymentId: string, amountMinor: number, notes: { orderId: string; refundId: string }) {
    // A timeout or crash can leave a refund created but not recorded on our side: find it by our id before sending another.
    const earlier = await this.call("look up earlier refunds", () => this.client.payments.fetchMultipleRefund(providerPaymentId, { count: 100 }));
    const existing = earlier.items.find((item) => (item.notes as Record<string, unknown> | undefined)?.refundId === notes.refundId);
    if (existing) return { providerRefundId: existing.id, status: existing.status };
    const refund = await this.call("refund the payment", () => this.client.payments.refund(providerPaymentId, { amount: amountMinor, speed: "normal", notes }));
    return { providerRefundId: refund.id, status: refund.status };
  }
}
