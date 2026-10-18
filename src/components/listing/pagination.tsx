import type { Route } from "next";
import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { listingQueryString, type ListingParams } from "@/shared/listing";
import { cn } from "@/lib/utils";

/** Crawlable pagination: real links (good for SEO and no-JS), windowed around the current page. */
export function Pagination({ basePath, params, page, pageCount }: { basePath: string; params: ListingParams; page: number; pageCount: number }) {
  if (pageCount <= 1) return null;
  const href = (target: number) => `${basePath}${listingQueryString({ ...params, page: target })}`;
  const pages = [...new Set([1, page - 1, page, page + 1, pageCount].filter((value) => value >= 1 && value <= pageCount))].sort((a, b) => a - b);
  return (
    <nav aria-label="Pagination" className="mt-16 flex items-center justify-center gap-1">
      {page > 1 ? (
        <Link href={href(page - 1) as Route} rel="prev" className="flex size-10 items-center justify-center border border-line-strong hover:border-ink" aria-label="Previous page">
          <ArrowLeft className="size-4" strokeWidth={1.5} />
        </Link>
      ) : null}
      {pages.map((value, index) => (
        <span key={value} className="flex items-center gap-1">
          {index > 0 && value - (pages[index - 1] ?? value) > 1 ? <span className="px-1 text-muted">…</span> : null}
          <Link
            href={href(value) as Route}
            aria-current={value === page ? "page" : undefined}
            className={cn("flex size-10 items-center justify-center text-sm tabular-nums", value === page ? "bg-ink text-paper" : "hover:bg-sand")}
          >
            {value}
          </Link>
        </span>
      ))}
      {page < pageCount ? (
        <Link href={href(page + 1) as Route} rel="next" className="flex size-10 items-center justify-center border border-line-strong hover:border-ink" aria-label="Next page">
          <ArrowRight className="size-4" strokeWidth={1.5} />
        </Link>
      ) : null}
    </nav>
  );
}
