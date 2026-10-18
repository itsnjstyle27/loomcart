import { Check } from "lucide-react";
import type { OrderDetailDTO } from "@/shared/types/orders";
import { formatDateTime } from "@/lib/utils";
import { cn } from "@/lib/utils";

const happyPath = [
  { status: "PAID", label: "Confirmed" },
  { status: "PROCESSING", label: "Preparing" },
  { status: "SHIPPED", label: "Shipped" },
  { status: "DELIVERED", label: "Delivered" },
] as const;

/** Progress tracker for the fulfilment path, plus the full event log underneath. */
export function OrderTimeline({ status, timeline }: { status: OrderDetailDTO["status"]; timeline: OrderDetailDTO["timeline"] }) {
  const reached = new Set(timeline.map((event) => event.status));
  const offPath = ["CANCELLED", "EXPIRED", "REFUND_PENDING", "REFUNDED", "PENDING_PAYMENT"].includes(status);
  const lastIndex = happyPath.reduce((index, step, current) => (reached.has(step.status) ? current : index), -1);

  return (
    <div>
      {!offPath || lastIndex >= 0 ? (
        <ol className="grid grid-cols-4" aria-label="Order progress">
          {happyPath.map((step, index) => {
            const done = index <= lastIndex;
            const at = timeline.find((event) => event.status === step.status)?.at;
            return (
              <li key={step.status} className="relative">
                <div className="flex items-center">
                  <span className={cn("relative z-[1] flex size-6 items-center justify-center rounded-full border", done ? "border-ink bg-ink text-paper" : "border-line-strong bg-paper")}>
                    {done ? <Check className="size-3.5" strokeWidth={2.5} /> : null}
                  </span>
                  {index < happyPath.length - 1 ? <span className={cn("h-px flex-1", index < lastIndex ? "bg-ink" : "bg-line-strong")} /> : null}
                </div>
                <p className={cn("mt-3 text-xs", done ? "font-medium" : "text-muted")}>{step.label}</p>
                {at ? <p className="text-[0.6875rem] text-muted">{formatDateTime(at)}</p> : null}
              </li>
            );
          })}
        </ol>
      ) : null}
      <ul className="mt-8 space-y-3 border-l border-line pl-5 text-sm">
        {[...timeline].reverse().map((event) => (
          <li key={`${event.status}-${event.at}`} className="relative">
            <span className="absolute top-1.5 -left-[1.4rem] size-2 rounded-full bg-ink" aria-hidden />
            <p>
              <span className="font-medium">{event.label}</span>
              {event.note ? <span className="text-muted"> · {event.note}</span> : null}
            </p>
            <p className="text-xs text-muted">{formatDateTime(event.at)}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
