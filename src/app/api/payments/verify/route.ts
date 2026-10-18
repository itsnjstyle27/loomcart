import { z } from "zod";
import { route, parseJson, json } from "@/server/http/route";
import { requireUser } from "@/server/auth/session";
import { verifyClientPayment } from "@/server/payments/payment.service";
import { enforceRateLimit, policies } from "@/server/security/rate-limit";

/**
 * POST /api/payments/verify — the Checkout handler's response. Verified with HMAC against
 * the provider order id stored on our side, then cross-checked with the gateway (order,
 * amount, currency) before the order is finalised. The webhook confirms independently.
 */
export const POST = route(async (request) => {
  const user = await requireUser();
  await enforceRateLimit(policies.payment, user.id);
  const body = await parseJson(request, z.record(z.string(), z.unknown()));
  return json(await verifyClientPayment(user.id, body));
});
