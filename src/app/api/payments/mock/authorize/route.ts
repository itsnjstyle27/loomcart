import { z } from "zod";
import { route, parseJson, json } from "@/server/http/route";
import { requireUser } from "@/server/auth/session";
import { simulateMockPayment } from "@/server/payments/payment.service";
import { getEnv } from "@/server/config/env";
import { NotFoundError } from "@/server/errors";

/**
 * Development / E2E only: plays the part of Razorpay Checkout for the mock gateway. The
 * request carries the simulated outcome, never card numbers or UPI ids. Returns 404 unless
 * the mock gateway is the configured provider (it is refused in production by env checks).
 */
export const POST = route(async (request) => {
  if (getEnv().paymentProvider !== "mock") throw new NotFoundError("Endpoint");
  const user = await requireUser();
  const body = await parseJson(request, z.record(z.string(), z.unknown()));
  return json(await simulateMockPayment(user.id, body));
});
