import { NextResponse } from "next/server";
import { route } from "@/server/http/route";
import { schedulerTick } from "@/server/jobs/scheduler";
import { UnauthorizedError } from "@/server/errors";
import { safeEqual } from "@/server/security/crypto";

/**
 * POST /api/cron/tick — external scheduler entry point (JOB_SCHEDULER=external): Vercel Cron,
 * a Kubernetes CronJob or GitHub Actions call this every minute with
 * `Authorization: Bearer $CRON_SECRET`. Idempotent: periodic jobs are deduplicated per window.
 */
export const POST = route(
  async (request) => {
    const secret = process.env.CRON_SECRET;
    const header = request.headers.get("authorization") ?? "";
    if (!secret || !safeEqual(header, `Bearer ${secret}`)) throw new UnauthorizedError("Invalid cron credentials.");
    const result = await schedulerTick();
    return NextResponse.json(result);
  },
  { csrf: false },
);
