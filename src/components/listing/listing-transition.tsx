"use client";

import type { Route } from "next";

import { createContext, use, useTransition, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { listingQueryString, parseListingParams, type ListingParams } from "@/shared/listing";
import { cn } from "@/lib/utils";

/**
 * Filter/sort/pagination changes are URL updates run inside a transition: the current grid
 * stays visible (dimmed) while the next server render streams in, instead of flashing a
 * skeleton on every click.
 */
type ListingNav = {
  params: ListingParams;
  pending: boolean;
  update: (patch: Partial<ListingParams>) => void;
  toggle: (key: "brand" | "color" | "size" | "style", value: string) => void;
  clearAll: () => void;
};

const Context = createContext<ListingNav | null>(null);

export function useListingNav(): ListingNav {
  const value = use(Context);
  if (!value) throw new Error("useListingNav must be used inside <ListingTransition>");
  return value;
}

export function ListingTransition({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const params = parseListingParams(new URLSearchParams(searchParams.toString()));

  const go = (next: Partial<ListingParams>) => {
    startTransition(() => {
      router.push(`${pathname}${listingQueryString(next)}` as Route, { scroll: false });
    });
  };

  const value: ListingNav = {
    params,
    pending,
    // Any filter change resets to page 1; changing page keeps the filters.
    update: (patch) => go({ ...params, page: 1, ...patch }),
    toggle: (key, item) => {
      const current = params[key];
      const nextValues = current.includes(item) ? current.filter((entry) => entry !== item) : [...current, item];
      go({ ...params, page: 1, [key]: nextValues });
    },
    clearAll: () => go({ q: params.q, category: params.category, collection: params.collection, brand: [], color: [], size: [], style: [], sort: params.sort, page: 1, sale: false }),
  };

  return <Context value={value}>{children}</Context>;
}

export function ListingResults({ children }: { children: ReactNode }) {
  const { pending } = useListingNav();
  return (
    <div className={cn("transition-opacity duration-300", pending && "pointer-events-none opacity-45")} aria-busy={pending}>
      {children}
    </div>
  );
}
