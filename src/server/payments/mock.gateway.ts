import { z } from "zod";
import { getStore } from "@/server/cache/store";
import { prisma } from "@/server/db/client";
import { NotFoundError } from "@/server/errors";
import { randomToken } from "@/server/security/crypto";
import type { GatewayPayment, PaymentGateway } from "@/server/payments/gateway";
import { checkoutSignature, verifyCheckoutSignature, verifyWebhookSignature, webhookSignature } from "@/server/payments/signatures";

/**
 * Local stand-in for Razorpay with the same contract and signature scheme, so checkout,
 * verification, webhooks, reconciliation and refunds all run end to end without network
 * access or credentials. Gateway state lives in the key-value store; because a real
 * provider's ledger is durable and the in-memory store is not, a record missing from the
 * store (after a dev restart, or for seeded orders that never went through the mock sheet)
 * is rebuilt from our stored copy of the payment.
 *
 * Never enabled in production (see env.ts). It signs any payment it is asked to approve.
 */
const record = z.object({
  id: z.string(),
  orderId: z.string(),
  status: z.enum(["created", "authorized", "captured", "refunded", "failed"]),
  amountMinor: z.number(),
  currency: z.string(),
  method: z.enum(["CARD", "UPI", "NETBANKING", "WALLET", "EMI", "OTHER"]),
  instrumentLabel: z.string().nullable(),
  errorCode: z.string().nullable(),
  errorDescription: z.string().nullable(),
});
const order = z.object({ id: z.string(), amountMinor: z.number(), currency: z.string(), paymentIds: z.array(z.string()) });
const TTL = 7 * 24 * 60 * 60;

export class MockGateway implements PaymentGateway {
  readonly provider = "MOCK" as const;
  readonly publicKey = "mock_key_test";

  constructor(private readonly secret: string) {}

  private async load<T>(key: string, schema: z.ZodType<T>): Promise<T | null> {
    const raw = await getStore().get(key);
    if (!raw) return null;
    const parsed = schema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  }

  async createOrder(input: { amountMinor: number; currency: string }) {
    const id = `order_mock_${randomToken(10)}`;
    await getStore().set(`mockpg:order:${id}`, JSON.stringify({ id, amountMinor: input.amountMinor, currency: input.currency, paymentIds: [] }), { ttlSeconds: TTL });
    return { providerOrderId: id };
  }

  /**
   * The mock checkout sheet calls this to simulate the customer completing (or failing) a
   * card/UPI payment. Returns what Razorpay's Checkout handler would receive.
   */
  async simulatePayment(providerOrderId: string, method: "CARD" | "UPI", outcome: "success" | "failure") {
    const existing = await this.load(`mockpg:order:${providerOrderId}`, order);
    if (!existing) throw new NotFoundError("Payment session");
    const payment: GatewayPayment = {
      id: `pay_mock_${randomToken(10)}`,
      orderId: providerOrderId,
      status: outcome === "success" ? "captured" : "failed",
      amountMinor: existing.amountMinor,
      currency: existing.currency,
      method,
      instrumentLabel: method === "CARD" ? "Visa •••• 1111" : "UPI",
      errorCode: outcome === "success" ? null : "BAD_REQUEST_ERROR",
      errorDescription: outcome === "success" ? null : method === "UPI" ? "UPI request was declined by the payer." : "Your card was declined by the bank.",
    };
    await getStore().set(`mockpg:payment:${payment.id}`, JSON.stringify(payment), { ttlSeconds: TTL });
    existing.paymentIds.push(payment.id);
    await getStore().set(`mockpg:order:${providerOrderId}`, JSON.stringify(existing), { ttlSeconds: TTL });
    return {
      payment,
      signature: outcome === "success" ? checkoutSignature(this.secret, providerOrderId, payment.id) : null,
    };
  }

  /** Build a Razorpay-shaped webhook body and its signature, as the provider would send it. */
  buildWebhook(payment: GatewayPayment): { body: string; signature: string; eventId: string } {
    const event = payment.status === "captured" ? "payment.captured" : "payment.failed";
    const body = JSON.stringify({
      entity: "event",
      event,
      contains: ["payment"],
      payload: {
        payment: {
          entity: {
            id: payment.id,
            order_id: payment.orderId,
            status: payment.status,
            amount: payment.amountMinor,
            currency: payment.currency,
            method: payment.method === "CARD" ? "card" : "upi",
            ...(payment.method === "CARD" ? { card: { network: "Visa", last4: "1111" } } : {}),
            error_code: payment.errorCode,
            error_description: payment.errorDescription,
          },
        },
      },
      created_at: Math.floor(Date.now() / 1_000),
    });
    return { body, signature: webhookSignature(this.secret, body), eventId: `evt_mock_${randomToken(10)}` };
  }

  verifyCheckoutSignature(storedProviderOrderId: string, providerPaymentId: string, signature: string) {
    return verifyCheckoutSignature(this.secret, storedProviderOrderId, providerPaymentId, signature);
  }

  verifyWebhookSignature(rawBody: string, signature: string | null) {
    return verifyWebhookSignature(this.secret, rawBody, signature);
  }

  private async hydrate(where: { providerPaymentId: string } | { providerOrderId: string }): Promise<GatewayPayment[]> {
    const rows = await prisma.payment.findMany({
      where: { provider: "MOCK", providerPaymentId: { not: null }, ...where },
      select: { providerPaymentId: true, providerOrderId: true, status: true, amountMinor: true, currency: true, method: true, instrumentLabel: true },
    });
    const statusFor = { CREATED: "created", AUTHORIZED: "authorized", CAPTURED: "captured", PARTIALLY_REFUNDED: "captured", REFUNDED: "refunded", FAILED: "failed" } as const;
    const payments = rows.map((row) => ({
      id: row.providerPaymentId!,
      orderId: row.providerOrderId,
      status: statusFor[row.status],
      amountMinor: row.amountMinor,
      currency: row.currency,
      method: row.method ?? "OTHER",
      instrumentLabel: row.instrumentLabel,
      errorCode: null,
      errorDescription: null,
    }));
    for (const payment of payments) await getStore().set(`mockpg:payment:${payment.id}`, JSON.stringify(payment), { ttlSeconds: TTL });
    return payments;
  }

  async fetchPayment(providerPaymentId: string) {
    const payment = (await this.load(`mockpg:payment:${providerPaymentId}`, record)) ?? (await this.hydrate({ providerPaymentId }))[0];
    if (!payment) throw new NotFoundError("Payment");
    return payment;
  }

  async fetchOrderPayments(providerOrderId: string) {
    const existing = await this.load(`mockpg:order:${providerOrderId}`, order);
    if (!existing) return this.hydrate({ providerOrderId });
    const payments = await Promise.all(existing.paymentIds.map((id) => this.load(`mockpg:payment:${id}`, record)));
    return payments.filter((payment): payment is GatewayPayment => payment !== null);
  }

  async capturePayment(providerPaymentId: string) {
    const payment = await this.fetchPayment(providerPaymentId);
    const captured = { ...payment, status: "captured" as const };
    await getStore().set(`mockpg:payment:${providerPaymentId}`, JSON.stringify(captured), { ttlSeconds: TTL });
    return captured;
  }

  async refund(providerPaymentId: string, amountMinor: number) {
    const payment = await this.fetchPayment(providerPaymentId);
    if (amountMinor >= payment.amountMinor) {
      await getStore().set(`mockpg:payment:${providerPaymentId}`, JSON.stringify({ ...payment, status: "refunded" }), { ttlSeconds: TTL });
    }
    return { providerRefundId: `rfnd_mock_${randomToken(10)}`, status: "processed" as const };
  }
}
