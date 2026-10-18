import { NextResponse } from "next/server";
import { route } from "@/server/http/route";
import { processWebhook } from "@/server/payments/webhook.service";
import { NotFoundError, ValidationError } from "@/server/errors";
import { getEnv } from "@/server/config/env";

/**
 * POST /api/webhooks/razorpay (and /mock in development).
 *
 * The body is read as raw text and verified with HMAC-SHA256 before parsing. CSRF origin
 * checks are disabled for this route only: the caller is the payment provider, authenticated
 * by the signature. Duplicates are acknowledged (200) without side effects; processing
 * failures return 500 so the provider retries.
 */
const MAX_BODY = 256 * 1024;

export const POST = route<{ provider: string }>(
  async (request, { params }) => {
    const { provider: raw } = await params;
    const provider = raw === "razorpay" ? "RAZORPAY" : raw === "mock" ? "MOCK" : null;
    if (!provider) throw new NotFoundError("Webhook");
    if (provider === "MOCK" && getEnv().paymentProvider !== "mock") throw new NotFoundError("Webhook");

    const body = await request.text();
    if (body.length > MAX_BODY) throw new ValidationError("Payload too large.");
    const result = await processWebhook(provider, body, request.headers.get("x-razorpay-signature"), request.headers.get("x-razorpay-event-id"));
    return NextResponse.json(result, { status: 200 });
  },
  { csrf: false },
);
