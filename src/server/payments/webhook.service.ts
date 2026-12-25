import { z } from "zod";
import type { PaymentProvider, Prisma } from "@/generated/prisma/client";
import { prisma } from "@/server/db/client";
import { UnauthorizedError, ValidationError } from "@/server/errors";
import { getGateway } from "@/server/payments/gateway";
import { fromRazorpayEntity } from "@/server/payments/razorpay.gateway";
import { completeRefund, failRefund, finalizeCapturedPayment, markPaymentFailed } from "@/server/payments/payment.service";
import { sha256Hex } from "@/server/security/crypto";
import { logger } from "@/server/observability/logger";

/**
 * Webhook inbox.
 *
 *  1. Verify HMAC over the RAW body (before parsing anything).
 *  2. Deduplicate on (provider, x-razorpay-event-id) via a unique row: redeliveries are
 *     acknowledged without side effects.
 *  3. Dispatch. Handlers are idempotent and tolerate out-of-order delivery (payment.failed
 *     after payment.captured is ignored by conditional updates).
 *  4. Record PROCESSED / IGNORED, or FAILED and rethrow so the provider retries.
 */
const log = logger.child("webhooks");

const paymentEntity = z.object({
  id: z.string(),
  order_id: z.string(),
  status: z.enum(["created", "authorized", "captured", "refunded", "failed"]),
  amount: z.union([z.number(), z.string()]),
  currency: z.string(),
  method: z.string().nullable().optional().transform((value) => value ?? "other"),
  bank: z.string().nullable().optional(),
  wallet: z.string().nullable().optional(),
  vpa: z.string().nullable().optional(),
  card: z.object({ network: z.string().optional(), last4: z.string().optional() }).nullable().optional(),
  error_code: z.string().nullable().optional(),
  error_description: z.string().nullable().optional(),
});

/** `notes` is what we sent with the refund; the provider sends `[]` when there are none. */
const refundEntity = z.object({ id: z.string(), notes: z.object({ refundId: z.uuid().optional() }).catch({}) });

const envelope = z.object({
  event: z.string().max(120),
  payload: z
    .object({
      payment: z.object({ entity: paymentEntity }).optional(),
      refund: z.object({ entity: refundEntity }).optional(),
    })
    .passthrough(),
});

export type WebhookResult = { status: "processed" | "duplicate" | "ignored" };

async function handle(provider: PaymentProvider, event: z.infer<typeof envelope>): Promise<"PROCESSED" | "IGNORED"> {
  const entity = event.payload.payment?.entity;
  switch (event.event) {
    case "payment.captured":
    case "order.paid":
    case "payment.authorized": {
      if (!entity) return "IGNORED";
      let gatewayPayment = fromRazorpayEntity(entity);
      const payment = await prisma.payment.findUnique({ where: { providerOrderId: gatewayPayment.orderId } });
      if (!payment || payment.provider !== provider) {
        log.warn("webhook for unknown payment session", { providerOrderId: gatewayPayment.orderId });
        return "IGNORED";
      }
      if (gatewayPayment.amountMinor !== payment.amountMinor || gatewayPayment.currency !== payment.currency) {
        await prisma.paymentEvent.create({ data: { paymentId: payment.id, type: "AMOUNT_MISMATCH", source: "WEBHOOK", detail: { gatewayAmount: gatewayPayment.amountMinor } } });
        log.error("webhook amount mismatch", { paymentId: payment.id });
        return "IGNORED";
      }
      if (gatewayPayment.status === "authorized") {
        // Auto-capture is the recommended dashboard setting; capture here if it is off.
        const gateway = await getGateway(provider);
        gatewayPayment = await gateway.capturePayment(gatewayPayment.id, payment.amountMinor, payment.currency);
      }
      if (gatewayPayment.status !== "captured") return "IGNORED";
      await finalizeCapturedPayment(payment.id, gatewayPayment, "WEBHOOK");
      return "PROCESSED";
    }
    case "payment.failed": {
      if (!entity) return "IGNORED";
      const gatewayPayment = fromRazorpayEntity(entity);
      const payment = await prisma.payment.findUnique({ where: { providerOrderId: gatewayPayment.orderId } });
      if (!payment) return "IGNORED";
      await markPaymentFailed(payment.id, gatewayPayment, "WEBHOOK");
      return "PROCESSED";
    }
    case "refund.processed": {
      const refund = event.payload.refund?.entity;
      if (!refund) return "IGNORED";
      await completeRefund(refund.id, "WEBHOOK", refund.notes.refundId);
      return "PROCESSED";
    }
    case "refund.failed": {
      const refund = event.payload.refund?.entity;
      if (!refund) return "IGNORED";
      await failRefund(refund.id, refund.notes.refundId);
      return "PROCESSED";
    }
    default:
      return "IGNORED";
  }
}

export async function processWebhook(provider: PaymentProvider, rawBody: string, signature: string | null, eventIdHeader: string | null): Promise<WebhookResult> {
  const gateway = await getGateway(provider);
  if (!gateway.verifyWebhookSignature(rawBody, signature)) {
    log.warn("webhook signature rejected", { provider });
    throw new UnauthorizedError("Invalid webhook signature.");
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawBody);
  } catch {
    throw new ValidationError("Webhook body is not JSON.");
  }
  const parsed = envelope.safeParse(parsedJson);
  if (!parsed.success) throw new ValidationError("Unrecognised webhook payload.");
  const event = parsed.data;
  const eventId = (eventIdHeader && /^[A-Za-z0-9_-]{6,120}$/.test(eventIdHeader) ? eventIdHeader : null) ?? `body:${sha256Hex(rawBody)}`;

  const inserted = await prisma.webhookEvent.createMany({
    data: [{ provider, eventId, eventType: event.event, payload: parsedJson as Prisma.InputJsonValue }],
    skipDuplicates: true,
  });
  if (inserted.count === 0) {
    const existing = await prisma.webhookEvent.findUnique({ where: { provider_eventId: { provider, eventId } }, select: { status: true } });
    if (existing && (existing.status === "PROCESSED" || existing.status === "IGNORED")) {
      log.info("duplicate webhook acknowledged", { provider, eventId, event: event.event });
      return { status: "duplicate" };
    }
    // RECEIVED (crashed mid-way) or FAILED: reprocess; handlers are idempotent.
  }

  try {
    const outcome = await handle(provider, event);
    await prisma.webhookEvent.update({
      where: { provider_eventId: { provider, eventId } },
      data: { status: outcome, processedAt: new Date(), attempts: { increment: 1 }, lastError: null },
    });
    log.info("webhook handled", { provider, eventId, event: event.event, outcome });
    return { status: outcome === "PROCESSED" ? "processed" : "ignored" };
  } catch (error) {
    await prisma.webhookEvent.update({
      where: { provider_eventId: { provider, eventId } },
      data: { status: "FAILED", attempts: { increment: 1 }, lastError: (error instanceof Error ? error.message : String(error)).slice(0, 500) },
    });
    throw error;
  }
}
