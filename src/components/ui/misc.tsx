import type { Route } from "next";
import { Star } from "lucide-react";
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { discountPercent, formatMoney } from "@/shared/money";

export function Skeleton({ className, ...props }: ComponentProps<"div">) {
  return <div aria-hidden className={cn("skeleton", className)} {...props} />;
}

export function Badge({
  tone = "neutral",
  className,
  ...props
}: ComponentProps<"span"> & { tone?: "neutral" | "ink" | "accent" | "success" | "warning" | "danger" | "outline" }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 px-2 py-0.5 text-2xs font-medium tracking-[0.08em] uppercase",
        tone === "neutral" && "bg-sand text-ink-soft",
        tone === "ink" && "bg-ink text-paper",
        tone === "accent" && "bg-accent text-white",
        tone === "success" && "bg-success-soft text-success",
        tone === "warning" && "bg-warning-soft text-warning",
        tone === "danger" && "bg-danger-soft text-danger",
        tone === "outline" && "border border-line-strong text-ink-soft",
        className,
      )}
      {...props}
    />
  );
}

export function Price({
  priceMinor,
  compareAtMinor,
  className,
  size = "md",
}: {
  priceMinor: number;
  compareAtMinor?: number | null;
  className?: string;
  size?: "sm" | "md" | "lg";
}) {
  const discount = discountPercent(priceMinor, compareAtMinor);
  return (
    <span className={cn("inline-flex flex-wrap items-baseline gap-x-2 tabular-nums", className)}>
      <span className={cn("text-ink", size === "lg" ? "text-xl" : size === "sm" ? "text-xs" : "text-sm", discount && "text-accent")}>
        {formatMoney(priceMinor)}
      </span>
      {discount && compareAtMinor ? (
        <>
          <span className={cn("text-faint line-through", size === "lg" ? "text-base" : "text-xs")}>
            <span className="sr-only">Was </span>
            {formatMoney(compareAtMinor)}
          </span>
          <span className={cn("text-accent", size === "lg" ? "text-sm" : "text-2xs")}>{discount}% off</span>
        </>
      ) : null}
    </span>
  );
}

export function Rating({ value, count, className, size = 12 }: { value: number | null; count?: number; className?: string; size?: number }) {
  if (value === null) return null;
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-xs text-muted", className)}>
      <span className="inline-flex" role="img" aria-label={`Rated ${value} out of 5`}>
        {[1, 2, 3, 4, 5].map((index) => (
          <Star
            key={index}
            width={size}
            height={size}
            strokeWidth={1.25}
            className={index <= Math.round(value) ? "fill-ink text-ink" : "fill-transparent text-line-strong"}
          />
        ))}
      </span>
      {count !== undefined ? <span className="tabular-nums">({count})</span> : null}
    </span>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center px-6 py-20 text-center", className)}>
      {icon ? <div className="mb-6 text-faint [&_svg]:size-10 [&_svg]:stroke-[1.1]">{icon}</div> : null}
      <h2 className="display text-3xl sm:text-4xl">{title}</h2>
      {description ? <p className="mt-3 max-w-md text-sm leading-relaxed text-muted">{description}</p> : null}
      {action ? <div className="mt-8">{action}</div> : null}
    </div>
  );
}

export function SectionHeading({
  eyebrow,
  title,
  action,
  className,
  description,
}: {
  eyebrow?: string;
  title: ReactNode;
  action?: { href: string; label: string };
  className?: string;
  description?: ReactNode;
}) {
  return (
    <div className={cn("mb-8 flex items-end justify-between gap-6", className)}>
      <div>
        {eyebrow ? <p className="eyebrow mb-3">{eyebrow}</p> : null}
        <h2 className="display text-4xl sm:text-5xl">{title}</h2>
        {description ? <p className="mt-3 max-w-xl text-sm text-muted">{description}</p> : null}
      </div>
      {action ? (
        <Link
          href={action.href as Route}
          className="link-underline shrink-0 pb-1 text-xs font-medium tracking-[0.14em] whitespace-nowrap uppercase"
        >
          {action.label}
        </Link>
      ) : null}
    </div>
  );
}

export function Breadcrumbs({ items, className }: { items: { label: string; href?: string }[]; className?: string }) {
  return (
    <nav aria-label="Breadcrumb" className={cn("text-xs text-muted", className)}>
      <ol className="flex flex-wrap items-center gap-1.5">
        {items.map((item, index) => (
          <li key={`${item.label}-${index}`} className="flex items-center gap-1.5">
            {index > 0 ? <span aria-hidden>/</span> : null}
            {item.href ? (
              <Link href={item.href as Route} className="hover:text-ink">
                {item.label}
              </Link>
            ) : (
              <span aria-current="page" className="text-ink-soft">
                {item.label}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
