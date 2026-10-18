import { RateLimitError } from "@/server/errors";
import { getStore, MemoryStore } from "@/server/cache/store";
import { logger } from "@/server/observability/logger";
import { opaqueDigest } from "@/server/security/crypto";

/**
 * Sliding-window-counter rate limiter (the approximation Cloudflare popularised): keep a
 * counter for the current and previous fixed windows and weight the previous one by how much
 * of it still overlaps the sliding window. Two INCRs per check, O(1) memory per key, and no
 * burst-at-the-boundary problem that plain fixed windows have.
 *
 * If the shared store errors, we fall back to a per-process limiter rather than failing open
 * (brute-force protection degrades to per-instance) or failing closed (outage blocks logins).
 */
export type RateLimitPolicy = { name: string; limit: number; windowMs: number };

export const policies = {
  login: { name: "login", limit: 8, windowMs: 15 * 60_000 },
  loginIp: { name: "login-ip", limit: 40, windowMs: 15 * 60_000 },
  register: { name: "register", limit: 5, windowMs: 60 * 60_000 },
  passwordReset: { name: "password-reset", limit: 5, windowMs: 60 * 60_000 },
  events: { name: "events", limit: 240, windowMs: 60_000 },
  cart: { name: "cart", limit: 120, windowMs: 60_000 },
  checkout: { name: "checkout", limit: 20, windowMs: 10 * 60_000 },
  payment: { name: "payment", limit: 30, windowMs: 10 * 60_000 },
  search: { name: "search", limit: 120, windowMs: 60_000 },
  review: { name: "review", limit: 10, windowMs: 60 * 60_000 },
  newsletter: { name: "newsletter", limit: 5, windowMs: 60 * 60_000 },
  upload: { name: "upload", limit: 30, windowMs: 10 * 60_000 },
} satisfies Record<string, RateLimitPolicy>;

export type RateLimitResult = { allowed: boolean; remaining: number; retryAfterSeconds: number };

const fallback = new MemoryStore();
const log = logger.child("rate-limit");

export async function checkRateLimit(policy: RateLimitPolicy, identifier: string, now = Date.now()): Promise<RateLimitResult> {
  const subject = opaqueDigest(`${policy.name}:${identifier}`).slice(0, 32);
  const windowIndex = Math.floor(now / policy.windowMs);
  const elapsedFraction = (now % policy.windowMs) / policy.windowMs;
  const currentKey = `lc:rl:${policy.name}:${subject}:${windowIndex}`;
  const previousKey = `lc:rl:${policy.name}:${subject}:${windowIndex - 1}`;

  const evaluate = async (store: { get(k: string): Promise<string | null>; incr(k: string, ttl: number): Promise<number> }) => {
    const [current, previousRaw] = await Promise.all([store.incr(currentKey, policy.windowMs * 2), store.get(previousKey)]);
    const previous = Number(previousRaw ?? 0);
    const weighted = previous * (1 - elapsedFraction) + current;
    const allowed = weighted <= policy.limit;
    const retryAfterSeconds = allowed ? 0 : Math.max(1, Math.ceil(((1 - elapsedFraction) * policy.windowMs) / 1_000));
    return { allowed, remaining: Math.max(0, Math.floor(policy.limit - weighted)), retryAfterSeconds };
  };

  try {
    return await evaluate(getStore());
  } catch (error) {
    log.warn("shared rate-limit store unavailable; using per-process limiter", { policy: policy.name, error });
    return evaluate(fallback);
  }
}

/** Throws RateLimitError when the caller is over the limit. */
export async function enforceRateLimit(policy: RateLimitPolicy, identifier: string): Promise<void> {
  const result = await checkRateLimit(policy, identifier);
  if (!result.allowed) throw new RateLimitError(result.retryAfterSeconds);
}

/**
 * Client address for rate limiting. Only the first X-Forwarded-For hop is used, which is
 * correct behind a single trusted proxy (Vercel, a load balancer). The value is digested
 * before it is used as a key or stored.
 */
export function clientAddress(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",", 1)[0]?.trim();
  const real = headers.get("x-real-ip")?.trim();
  return (forwarded || real || "unknown").slice(0, 64);
}
