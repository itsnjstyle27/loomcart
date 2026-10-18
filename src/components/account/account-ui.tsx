import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { OrderStatusDTO } from "@/shared/types/commerce";

export function AccountHeading({ title, description, action }: { title: string; description?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-10 flex flex-wrap items-end justify-between gap-4 border-b border-line pb-6">
      <div>
        <h1 className="display text-4xl sm:text-5xl">{title}</h1>
        {description ? <p className="mt-2 text-sm text-muted">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function AccountSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading">
      <div className="skeleton h-12 w-64" />
      <div className="mt-10 space-y-3">
        <div className="skeleton h-28" />
        <div className="skeleton h-28" />
        <div className="skeleton h-28" />
      </div>
    </div>
  );
}

const tone: Record<OrderStatusDTO, string> = {
  PENDING_PAYMENT: "bg-warning-soft text-warning",
  PAID: "bg-success-soft text-success",
  PROCESSING: "bg-success-soft text-success",
  SHIPPED: "bg-sand text-ink",
  DELIVERED: "bg-ink text-paper",
  CANCELLED: "bg-sand text-muted",
  EXPIRED: "bg-sand text-muted",
  REFUND_PENDING: "bg-warning-soft text-warning",
  REFUNDED: "bg-sand text-muted",
};

export function StatusPill({ status, label }: { status: OrderStatusDTO; label: string }) {
  return <span className={cn("inline-flex px-2.5 py-1 text-[0.6875rem] font-medium tracking-[0.06em] uppercase", tone[status])}>{label}</span>;
}

export function CardLink({ href, title, body }: { href: string; title: string; body: string }) {
  return (
    <Link href={href as Route} className="group block border border-line bg-canvas p-6 transition-colors hover:border-ink">
      <p className="text-sm font-medium">{title}</p>
      <p className="mt-1 text-sm text-muted">{body}</p>
    </Link>
  );
}
