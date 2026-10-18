import { z } from "zod";
import { getStore } from "@/server/cache/store";
import { logger } from "@/server/observability/logger";

/**
 * Recommendation caching with generation counters.
 *
 * Ranked product ids are cached per (strategy version, surface, subject, anchor, generation).
 * Invalidation is a single INCR of the subject's generation; old entries simply stop being
 * addressed and expire by TTL. No key scanning, no thundering deletes.
 *
 * TTLs: signed-in 15 min, anonymous session 10 min, shared cold-start 30 min. Significant
 * behaviour (cart, wishlist, purchase) bumps the generation immediately; views bump it every
 * third view so browsing refreshes the rail without discarding the cache on every page.
 */
const log = logger.child("recommendations.cache");

export type Subject = { userId: string | null; sessionId: string | null };

export function subjectKey(subject: Subject): string {
  if (subject.userId) return `u:${subject.userId}`;
  if (subject.sessionId) return `s:${subject.sessionId}`;
  return "anon";
}

export function ttlFor(subject: Subject): number {
  if (subject.userId) return 15 * 60;
  if (subject.sessionId) return 10 * 60;
  return 30 * 60;
}

const cachedListSchema = z.array(
  z.object({
    productId: z.string(),
    score: z.number(),
    reason: z.string(),
    explanation: z.string(),
    algorithmVersion: z.string(),
  }),
);
export type CachedList = z.infer<typeof cachedListSchema>;

async function generation(subject: Subject): Promise<string> {
  try {
    return (await getStore().get(`rec:gen:${subjectKey(subject)}`)) ?? "0";
  } catch {
    return "0";
  }
}

export async function cacheKeyFor(version: string, surface: string, subject: Subject, anchor: string) {
  return `rec:${version}:${surface}:${subjectKey(subject)}:${anchor}:g${await generation(subject)}`;
}

export async function readCachedList(key: string): Promise<CachedList | null> {
  try {
    const raw = await getStore().get(key);
    if (!raw) return null;
    const parsed = cachedListSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch (error) {
    log.warn("recommendation cache read failed", { error });
    return null;
  }
}

export async function writeCachedList(key: string, list: CachedList, ttlSeconds: number) {
  try {
    await getStore().set(key, JSON.stringify(list), { ttlSeconds });
  } catch (error) {
    log.warn("recommendation cache write failed", { error });
  }
}

/** Invalidate everything cached for this subject (all surfaces, all anchors). */
export async function invalidateRecommendations(subject: Subject): Promise<void> {
  try {
    await getStore().incr(`rec:gen:${subjectKey(subject)}`, 7 * 86_400_000);
  } catch (error) {
    log.warn("recommendation invalidation failed", { error });
  }
}

/** Views are frequent: refresh every third one. */
export async function noteViewForInvalidation(subject: Subject): Promise<void> {
  try {
    const count = await getStore().incr(`rec:views:${subjectKey(subject)}`, 60 * 60_000);
    if (count % 3 === 0) await invalidateRecommendations(subject);
  } catch (error) {
    log.warn("recommendation view counter failed", { error });
  }
}

// ─── Served sets (impression / click validation) ───────────────────────────────────────────

const servedSchema = z.object({
  userId: z.string().nullable(),
  sessionId: z.string().nullable(),
  surface: z.enum(["HOME", "PRODUCT", "CART", "ACCOUNT"]),
  items: z.array(z.object({ productId: z.string(), position: z.number(), reason: z.string(), score: z.number(), algorithmVersion: z.string() })),
});
export type ServedSet = z.infer<typeof servedSchema>;

/**
 * What we actually showed for a request id. Impression/click beacons only send ids; reason,
 * position and algorithm version come from here, so analytics cannot be polluted by forged
 * client payloads.
 */
export async function rememberServedSet(requestId: string, served: ServedSet) {
  try {
    await getStore().set(`rec:req:${requestId}`, JSON.stringify(served), { ttlSeconds: 2 * 60 * 60 });
  } catch (error) {
    log.warn("could not store served set", { error });
  }
}

export async function readServedSet(requestId: string): Promise<ServedSet | null> {
  try {
    const raw = await getStore().get(`rec:req:${requestId}`);
    if (!raw) return null;
    const parsed = servedSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
