"use client";

/**
 * Behaviour beacons. One small queue for the whole app: events are batched and flushed every
 * few seconds, when the batch fills, and when the page is hidden (sendBeacon survives
 * navigation and tab close). Components call `track()`; none of them talk to the network.
 *
 * Only browsing signals are sent from the client. Cart, wishlist and purchase events are
 * recorded server-side by the services that perform those actions.
 */
export type ClientEvent =
  | { type: "PRODUCT_CLICK"; productId: string; source?: string }
  | { type: "SEARCH"; query: string; resultCount?: number }
  | { type: "CATEGORY_VIEW"; categorySlug: string }
  | { type: "BRAND_VIEW"; brandSlug: string }
  | { type: "RECOMMENDATION_IMPRESSION"; requestId: string; productIds: string[] }
  | { type: "RECOMMENDATION_CLICK"; requestId: string; productId: string }
  | { type: "ENGAGEMENT"; eventId: string; dwellMs: number };

const queue: ClientEvent[] = [];
const MAX_BATCH = 20;
let timer: ReturnType<typeof setTimeout> | undefined;
let listening = false;

function send(batch: ClientEvent[], useBeacon: boolean) {
  const body = JSON.stringify({ events: batch });
  if (useBeacon && typeof navigator !== "undefined" && "sendBeacon" in navigator) {
    if (navigator.sendBeacon("/api/events", new Blob([body], { type: "application/json" }))) return;
  }
  void fetch("/api/events", { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true, credentials: "same-origin" }).catch(() => undefined);
}

export function flush(useBeacon = false) {
  if (timer) clearTimeout(timer);
  timer = undefined;
  while (queue.length > 0) send(queue.splice(0, MAX_BATCH), useBeacon);
}

function listen() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush(true);
  });
  window.addEventListener("pagehide", () => flush(true));
}

export function track(event: ClientEvent) {
  listen();
  queue.push(event);
  if (queue.length >= MAX_BATCH) flush();
  else if (!timer) timer = setTimeout(() => flush(), 3_000);
}

/** Product views are sent immediately (the server returns an event id for dwell reporting). */
export async function trackProductView(productId: string): Promise<string | null> {
  try {
    const response = await fetch("/api/events/view", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ productId }),
      credentials: "same-origin",
      keepalive: true,
    });
    if (!response.ok) return null;
    const payload = (await response.json()) as { eventId: string | null };
    return payload.eventId;
  } catch {
    return null;
  }
}

/** Remember which recommendation led to a product page so a later add-to-cart is attributed. */
const ATTRIBUTION_KEY = "loomcart:rec-attribution";

export function rememberRecommendation(productId: string, requestId: string) {
  try {
    const map = JSON.parse(sessionStorage.getItem(ATTRIBUTION_KEY) ?? "{}") as Record<string, { requestId: string; at: number }>;
    map[productId] = { requestId, at: Date.now() };
    sessionStorage.setItem(ATTRIBUTION_KEY, JSON.stringify(map));
  } catch {
    /* storage unavailable */
  }
}

export function recommendationFor(productId: string): string | undefined {
  try {
    const map = JSON.parse(sessionStorage.getItem(ATTRIBUTION_KEY) ?? "{}") as Record<string, { requestId: string; at: number }>;
    const entry = map[productId];
    return entry && Date.now() - entry.at < 2 * 60 * 60_000 ? entry.requestId : undefined;
  } catch {
    return undefined;
  }
}
