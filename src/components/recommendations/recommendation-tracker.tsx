"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { rememberRecommendation, track } from "@/lib/tracking";

/**
 * Wraps a server-rendered recommendation rail and reports, once per request id:
 *   - impressions: a card ≥50% visible for ≥600ms (IntersectionObserver), batched
 *   - clicks: any click inside a card (event delegation on data-product-id)
 * A click also remembers the request id so a later add-to-cart is attributed.
 */
export function RecommendationTracker({ requestId, children }: { requestId: string; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = root.current;
    if (!element || typeof IntersectionObserver === "undefined") return;
    const seen = new Set<string>();
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    let pending: string[] = [];
    let flushTimer: ReturnType<typeof setTimeout> | undefined;
    const flushImpressions = () => {
      if (pending.length) track({ type: "RECOMMENDATION_IMPRESSION", requestId, productIds: pending });
      pending = [];
      flushTimer = undefined;
    };
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = (entry.target as HTMLElement).dataset.productId;
          if (!id || seen.has(id)) continue;
          if (entry.isIntersecting) {
            timers.set(
              id,
              setTimeout(() => {
                seen.add(id);
                pending.push(id);
                flushTimer ??= setTimeout(flushImpressions, 800);
                observer.unobserve(entry.target);
              }, 600),
            );
          } else {
            clearTimeout(timers.get(id));
          }
        }
      },
      { threshold: 0.5 },
    );
    element.querySelectorAll<HTMLElement>("[data-product-id]").forEach((card) => observer.observe(card));
    return () => {
      observer.disconnect();
      timers.forEach(clearTimeout);
      if (flushTimer) {
        clearTimeout(flushTimer);
        flushImpressions();
      }
    };
  }, [requestId]);

  return (
    <div
      ref={root}
      onClickCapture={(event) => {
        const card = (event.target as HTMLElement).closest<HTMLElement>("[data-product-id]");
        const productId = card?.dataset.productId;
        if (!productId) return;
        // Wishlist/quick-add buttons are interactions, not navigation clicks.
        if ((event.target as HTMLElement).closest("button")) return;
        rememberRecommendation(productId, requestId);
        track({ type: "RECOMMENDATION_CLICK", requestId, productId });
      }}
    >
      {children}
    </div>
  );
}
