"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api-client";

/**
 * Shown when the shopper lands on the confirmation page before the payment is final (e.g.
 * UPI approval pending, or verification raced the webhook). Polls the order for up to a
 * minute, then refreshes the server-rendered page once it changes.
 */
export function AwaitPayment({ orderNumber }: { orderNumber: string }) {
  const router = useRouter();
  const [timedOut, setTimedOut] = useState(false);
  useEffect(() => {
    let attempts = 0;
    const timer = setInterval(async () => {
      attempts += 1;
      try {
        const order = await apiFetch<{ status: string }>(`/api/orders/${orderNumber}`);
        if (order.status !== "PENDING_PAYMENT") {
          clearInterval(timer);
          router.refresh();
        }
      } catch {
        /* keep polling */
      }
      if (attempts >= 30) {
        clearInterval(timer);
        setTimedOut(true);
      }
    }, 2_000);
    return () => clearInterval(timer);
  }, [orderNumber, router]);
  return timedOut ? <p className="mt-6 text-xs text-muted">Still waiting. Check your orders page in a few minutes.</p> : <div className="mx-auto mt-8 h-0.5 w-40 overflow-hidden bg-line"><div className="h-full w-1/3 animate-[shimmer_1.2s_linear_infinite] bg-ink" /></div>;
}
