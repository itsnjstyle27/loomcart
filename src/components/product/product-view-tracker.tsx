"use client";

import { useEffect } from "react";
import { trackProductView, track } from "@/lib/tracking";

/**
 * One qualified view per product page visit: sent once the page has been visible for 2s
 * (bounces don't count), then dwell time is reported when the shopper leaves. Re-renders and
 * Strict Mode double effects cannot produce duplicate views; the server also dedupes.
 */
const QUALIFY_MS = 2_000;

export function ProductViewTracker({ productId }: { productId: string }) {
  useEffect(() => {
    let eventId: string | null = null;
    let visibleSince: number | null = document.visibilityState === "visible" ? performance.now() : null;
    let dwell = 0;
    let cancelled = false;

    const qualify = setTimeout(async () => {
      if (cancelled) return;
      eventId = await trackProductView(productId);
    }, QUALIFY_MS);

    const pause = () => {
      if (visibleSince !== null) dwell += performance.now() - visibleSince;
      visibleSince = null;
    };
    const report = () => {
      pause();
      if (eventId && dwell >= 30_000) {
        track({ type: "ENGAGEMENT", eventId, dwellMs: Math.round(dwell) });
        eventId = null; // report once
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") report();
      else visibleSince = performance.now();
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      cancelled = true;
      clearTimeout(qualify);
      document.removeEventListener("visibilitychange", onVisibility);
      report();
    };
  }, [productId]);
  return null;
}
