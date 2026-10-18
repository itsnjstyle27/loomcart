import { NextResponse } from "next/server";
import { connection } from "next/server";
import { prisma } from "@/server/db/client";
import { getStore } from "@/server/cache/store";

/**
 * GET /api/health — liveness + dependency readiness for load balancers and Docker
 * HEALTHCHECK. Reports status only (no versions, hostnames or error text).
 */
export async function GET() {
  await connection();
  const checks: Record<string, "ok" | "error"> = {};
  const started = performance.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    checks.database = "ok";
  } catch {
    checks.database = "error";
  }
  try {
    const store = getStore();
    await store.set("health:ping", "1", { ttlSeconds: 10 });
    checks.cache = "ok";
  } catch {
    checks.cache = "error";
  }
  const healthy = Object.values(checks).every((value) => value === "ok");
  return NextResponse.json({ status: healthy ? "ok" : "degraded", checks, latencyMs: Math.round(performance.now() - started) }, { status: healthy ? 200 : 503, headers: { "cache-control": "no-store" } });
}
