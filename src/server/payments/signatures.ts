import { hmacSha256Hex, safeEqual } from "@/server/security/crypto";

/**
 * Razorpay signature schemes (the mock gateway uses the same scheme with its own secret).
 *
 *  - Checkout success: HMAC_SHA256(`${order_id}|${payment_id}`, key_secret). The order id
 *    must be the one WE stored when creating the order, never the one echoed by the client,
 *    or an attacker could replay a signature from a cheaper order.
 *  - Webhooks: HMAC_SHA256(raw request body, webhook_secret). The raw bytes must be used:
 *    re-serialising parsed JSON changes whitespace/ordering and breaks the signature.
 *
 * Comparisons are constant-time.
 */
const HEX_64 = /^[a-f0-9]{64}$/i;

export function checkoutSignature(secret: string, providerOrderId: string, providerPaymentId: string): string {
  return hmacSha256Hex(secret, `${providerOrderId}|${providerPaymentId}`);
}

export function verifyCheckoutSignature(secret: string, storedProviderOrderId: string, providerPaymentId: string, signature: string): boolean {
  if (!secret || !HEX_64.test(signature) || providerPaymentId.length > 100) return false;
  return safeEqual(checkoutSignature(secret, storedProviderOrderId, providerPaymentId), signature.toLowerCase());
}

export function webhookSignature(secret: string, rawBody: string): string {
  return hmacSha256Hex(secret, rawBody);
}

export function verifyWebhookSignature(secret: string, rawBody: string, signature: string | null): boolean {
  if (!secret || !signature || !HEX_64.test(signature)) return false;
  return safeEqual(webhookSignature(secret, rawBody), signature.toLowerCase());
}
