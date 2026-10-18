"use client";

import { X } from "lucide-react";
import { useListingNav } from "@/components/listing/listing-transition";
import { NativeSelect } from "@/components/ui/field";
import { effectiveSort, hasActiveFilters, priceBands, sortOptions } from "@/shared/listing";
import { colorFamilyLabel } from "@/shared/color-family";
import type { Facets } from "@/shared/types/catalog";
import { formatMoney } from "@/shared/money";

export function SortSelect() {
  const { params, update } = useListingNav();
  const options = sortOptions.filter((option) => option.value !== "relevance" || params.q);
  return (
    <label className="flex items-center gap-3 text-xs">
      <span className="hidden tracking-[0.12em] text-muted uppercase sm:inline">Sort</span>
      <NativeSelect value={effectiveSort(params)} onChange={(event) => update({ sort: event.target.value as (typeof sortOptions)[number]["value"] })} className="h-10 w-auto min-w-44 text-xs" aria-label="Sort products">
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </NativeSelect>
    </label>
  );
}

/** Removable chips for every active filter, plus "clear all". */
export function ActiveFilters({ facets }: { facets: Facets }) {
  const { params, toggle, update, clearAll } = useListingNav();
  if (!hasActiveFilters(params)) return null;
  const label = (list: { value: string; label: string }[], value: string) => list.find((option) => option.value === value)?.label ?? value;
  const chips: { key: string; text: string; remove: () => void }[] = [
    ...params.size.map((value) => ({ key: `size-${value}`, text: `Size ${value}`, remove: () => toggle("size", value) })),
    ...params.color.map((value) => ({ key: `color-${value}`, text: colorFamilyLabel(value), remove: () => toggle("color", value) })),
    ...params.brand.map((value) => ({ key: `brand-${value}`, text: label(facets.brands, value), remove: () => toggle("brand", value) })),
    ...params.style.map((value) => ({ key: `style-${value}`, text: label(facets.styles, value), remove: () => toggle("style", value) })),
    ...(params.for ? [{ key: "for", text: params.for === "women" ? "Women" : "Men", remove: () => update({ for: undefined }) }] : []),
    ...(params.sale ? [{ key: "sale", text: "On sale", remove: () => update({ sale: false }) }] : []),
    ...(params.minPrice !== undefined || params.maxPrice !== undefined
      ? [
          {
            key: "price",
            text:
              priceBands.find((band) => band.min === params.minPrice && (band.max ?? undefined) === params.maxPrice)?.label ??
              `${formatMoney((params.minPrice ?? 0) * 100)} – ${params.maxPrice !== undefined ? formatMoney(params.maxPrice * 100) : "any"}`,
            remove: () => update({ minPrice: undefined, maxPrice: undefined }),
          },
        ]
      : []),
  ];
  return (
    <div className="flex flex-wrap items-center gap-2">
      {chips.map((chip) => (
        <button key={chip.key} type="button" onClick={chip.remove} className="flex items-center gap-1.5 bg-sand px-3 py-1.5 text-xs transition-colors hover:bg-sand-deep" aria-label={`Remove filter ${chip.text}`}>
          {chip.text} <X className="size-3" strokeWidth={2} />
        </button>
      ))}
      <button type="button" onClick={clearAll} className="px-2 text-xs underline underline-offset-4">
        Clear all
      </button>
    </div>
  );
}
