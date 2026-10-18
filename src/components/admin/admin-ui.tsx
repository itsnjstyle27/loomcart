import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight, Minus, Search } from "lucide-react";
import { cn } from "@/lib/utils";

/** Building blocks shared by the back-office pages (server-renderable). */

export function AdminHeading({ title, description, actions, eyebrow }: { title: string; description?: ReactNode; actions?: ReactNode; eyebrow?: string }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow ? <p className="eyebrow mb-2">{eyebrow}</p> : null}
        <h1 className="display text-4xl sm:text-5xl">{title}</h1>
        {description ? <p className="mt-2 max-w-2xl text-sm text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function Panel({ title, description, action, children, className, bodyClassName }: { title?: string; description?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; bodyClassName?: string }) {
  return (
    <section className={cn("min-w-0 border border-line bg-canvas", className)}>
      {title ? (
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <h2 className="text-sm font-medium">{title}</h2>
            {description ? <p className="mt-0.5 text-xs text-muted">{description}</p> : null}
          </div>
          {action}
        </header>
      ) : null}
      <div className={cn("p-5", bodyClassName)}>{children}</div>
    </section>
  );
}

/** Signed change versus the previous period. Colour = direction × whether up is good, always with an arrow and sign. */
export function Delta({ change, goodWhenUp = true, label = "vs previous period" }: { change: number | null; goodWhenUp?: boolean; label?: string }) {
  if (change === null) return <span className="text-xs text-muted">No prior data</span>;
  const flat = Math.abs(change) < 0.005;
  const up = change > 0;
  const good = flat ? null : up === goodWhenUp;
  const Icon = flat ? Minus : up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={cn("inline-flex items-center gap-1 text-xs tabular-nums", good === null ? "text-muted" : good ? "text-success" : "text-danger")}>
      <Icon className="size-3.5" strokeWidth={2} aria-hidden />
      <span>
        {flat ? "0%" : `${up ? "+" : "−"}${Math.abs(change * 100).toFixed(Math.abs(change) < 0.1 ? 1 : 0)}%`}
        <span className="sr-only"> {label}</span>
      </span>
    </span>
  );
}

export function StatTile({ label, value, change, goodWhenUp, hint, trend, hero }: { label: string; value: string; change?: number | null; goodWhenUp?: boolean; hint?: ReactNode; trend?: ReactNode; hero?: boolean }) {
  return (
    <div className={cn("flex flex-col justify-between gap-3 border border-line bg-canvas p-5", hero && "sm:col-span-2")}>
      <p className="text-xs text-muted">{label}</p>
      <div className="flex items-end justify-between gap-4">
        <div className="min-w-0">
          <p className={cn("font-semibold tracking-tight", hero ? "text-5xl" : "text-3xl")}>{value}</p>
          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
            {change !== undefined ? <Delta change={change} goodWhenUp={goodWhenUp} /> : null}
            {hint ? <span className="text-xs text-muted">{hint}</span> : null}
          </div>
        </div>
        {trend ? <div className="hidden shrink-0 sm:block">{trend}</div> : null}
      </div>
    </div>
  );
}

export function FilterTabs({ items, active, label }: { items: { key: string; label: string; href: string; count?: number }[]; active: string; label: string }) {
  return (
    <nav aria-label={label} className="scrollbar-none -mx-1 flex gap-1 overflow-x-auto px-1">
      {items.map((item) => (
        <Link
          key={item.key}
          href={item.href as Route}
          aria-current={item.key === active ? "page" : undefined}
          className={cn("inline-flex shrink-0 items-center gap-2 px-3 py-1.5 text-xs transition-colors", item.key === active ? "bg-ink text-paper" : "text-ink-soft hover:bg-sand")}
        >
          {item.label}
          {item.count !== undefined ? <span className={cn("tabular-nums", item.key === active ? "text-paper/70" : "text-muted")}>{item.count}</span> : null}
        </Link>
      ))}
    </nav>
  );
}

/** GET search form: the URL stays the source of truth, so results are shareable and back-button friendly. */
export function SearchBox({ action, defaultValue, placeholder, hidden }: { action: string; defaultValue?: string; placeholder: string; hidden?: Record<string, string | undefined> }) {
  return (
    <form action={action} role="search" className="relative w-full max-w-xs">
      {Object.entries(hidden ?? {}).map(([name, value]) => (value ? <input key={name} type="hidden" name={name} value={value} /> : null))}
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" strokeWidth={1.5} aria-hidden />
      <input
        type="search"
        name="q"
        defaultValue={defaultValue}
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-9 w-full border border-line-strong bg-canvas pr-3 pl-9 text-sm placeholder:text-faint focus:border-ink focus:outline-none"
      />
    </form>
  );
}

export function Pager({ page, pageCount, href }: { page: number; pageCount: number; href: (page: number) => string }) {
  if (pageCount <= 1) return null;
  return (
    <nav aria-label="Pagination" className="flex items-center justify-between gap-4 border-t border-line px-5 py-3 text-xs">
      <span className="text-muted tabular-nums">
        Page {page} of {pageCount}
      </span>
      <span className="flex gap-1">
        {page > 1 ? (
          <Link href={href(page - 1) as Route} className="border border-line-strong px-3 py-1.5 hover:border-ink">
            Previous
          </Link>
        ) : null}
        {page < pageCount ? (
          <Link href={href(page + 1) as Route} className="border border-line-strong px-3 py-1.5 hover:border-ink">
            Next
          </Link>
        ) : null}
      </span>
    </nav>
  );
}

/** Table chrome: hairline rows, uppercase micro headers, numbers right-aligned in tabular figures. */
export function DataTable({ children, className, caption }: { children: ReactNode; className?: string; caption?: string }) {
  return (
    <div className={cn("overflow-x-auto", className)}>
      <table className="w-full min-w-[40rem] border-collapse text-sm [&_td]:border-t [&_td]:border-line [&_td]:px-5 [&_td]:py-3 [&_th]:px-5 [&_th]:py-2.5 [&_th]:whitespace-nowrap [&_th]:text-left [&_th]:text-2xs [&_th]:font-medium [&_th]:tracking-[0.12em] [&_th]:text-muted [&_th]:uppercase [&_tbody_tr]:transition-colors [&_tbody_tr:hover]:bg-paper/60">
        {caption ? <caption className="sr-only">{caption}</caption> : null}
        {children}
      </table>
    </div>
  );
}

export function Num({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("tabular-nums", className)}>{children}</span>;
}

const productTone = { ACTIVE: "bg-success-soft text-success", DRAFT: "bg-sand text-ink-soft", ARCHIVED: "bg-sand text-muted" } as const;
export function ProductStatusBadge({ status }: { status: keyof typeof productTone }) {
  return <span className={cn("inline-flex px-2 py-0.5 text-2xs font-medium tracking-[0.06em] uppercase", productTone[status])}>{status === "ACTIVE" ? "Active" : status === "DRAFT" ? "Draft" : "Archived"}</span>;
}

export function StockBadge({ available, threshold }: { available: number; threshold: number }) {
  if (available <= 0) return <span className="inline-flex items-center gap-1 text-xs text-danger">● Out of stock</span>;
  if (available <= threshold) return <span className="inline-flex items-center gap-1 text-xs text-warning">● Low · {available}</span>;
  return <span className="text-xs text-success tabular-nums">{available} in stock</span>;
}

export function percent(value: number, digits = 1) {
  return `${(value * 100).toFixed(digits)}%`;
}

export function AdminSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading">
      <div className="skeleton h-12 w-72" />
      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="skeleton h-32" />
        ))}
      </div>
      <div className="skeleton mt-6 h-80" />
    </div>
  );
}
