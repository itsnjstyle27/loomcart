/**
 * Pure recently-viewed list operations, shared by the guest cookie and the account history.
 * Invariants: most recent first, no duplicates, at most `max` entries.
 */
export const RECENTLY_VIEWED_LIMIT = 10;

export type ViewEntry = { productId: string; viewedAt: number };

/** Record a view: the product moves to the front (re-viewing never duplicates). */
export function pushView(list: ViewEntry[], productId: string, viewedAt: number, max = RECENTLY_VIEWED_LIMIT): ViewEntry[] {
  return [{ productId, viewedAt }, ...list.filter((entry) => entry.productId !== productId)].slice(0, max);
}

/**
 * Merge two histories (guest cookie + account) by true view time: union by product keeping
 * the latest view of each, newest first, capped. Guest views made just before signing in
 * naturally land ahead of older account history.
 */
export function mergeHistories(a: ViewEntry[], b: ViewEntry[], max = RECENTLY_VIEWED_LIMIT): ViewEntry[] {
  const latest = new Map<string, number>();
  for (const entry of [...a, ...b]) {
    latest.set(entry.productId, Math.max(latest.get(entry.productId) ?? 0, entry.viewedAt));
  }
  return [...latest.entries()]
    .map(([productId, viewedAt]) => ({ productId, viewedAt }))
    .sort((x, y) => y.viewedAt - x.viewedAt || x.productId.localeCompare(y.productId))
    .slice(0, max);
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Cookie codec: base64url JSON of [productId, epochSeconds] pairs. Untrusted input → validated. */
export function encodeHistoryCookie(list: ViewEntry[]): string {
  return Buffer.from(JSON.stringify(list.map((entry) => [entry.productId, Math.floor(entry.viewedAt / 1_000)]))).toString("base64url");
}

export function decodeHistoryCookie(value: string | undefined): ViewEntry[] {
  if (!value || value.length > 2_048) return [];
  try {
    const parsed: unknown = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (!Array.isArray(parsed)) return [];
    const entries: ViewEntry[] = [];
    for (const item of parsed.slice(0, RECENTLY_VIEWED_LIMIT)) {
      if (!Array.isArray(item) || typeof item[0] !== "string" || typeof item[1] !== "number") continue;
      if (!uuidPattern.test(item[0]) || !Number.isFinite(item[1])) continue;
      entries.push({ productId: item[0].toLowerCase(), viewedAt: item[1] * 1_000 });
    }
    return mergeHistories(entries, []);
  } catch {
    return [];
  }
}
