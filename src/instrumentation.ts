import type { Instrumentation } from "next";

/**
 * Process start-up hook (Node.js runtime only).
 *  - JOB_SCHEDULER=inline: start the in-process maintenance scheduler (reservation expiry,
 *    payment reconciliation, popularity, cleanup). Use "external" with a cron hitting
 *    POST /api/cron/tick on serverless or multi-instance deployments.
 *  - Observability: this is where an OpenTelemetry SDK (@vercel/otel) or Sentry would be
 *    registered; `onRequestError` below already funnels every server render/handler error.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  if ((process.env.JOB_SCHEDULER ?? "inline") === "inline" && process.env.DATABASE_URL) {
    const { startInlineScheduler } = await import("@/server/jobs/scheduler");
    startInlineScheduler();
  }
}

export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  const { reportError } = await import("@/server/observability/logger");
  reportError(error, {
    path: request.path,
    method: request.method,
    requestId: request.headers["x-request-id"],
    routePath: context.routePath,
    routeType: context.routeType,
    renderSource: context.renderSource,
  });
};
