"use client";

import { useState } from "react";
import { Check, SlidersHorizontal, X } from "lucide-react";
import { useListingNav } from "@/components/listing/listing-transition";
import { Dialog, DialogClose, DialogTitle, DialogTrigger, SheetContent } from "@/components/ui/dialog";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { hasActiveFilters, priceBands } from "@/shared/listing";
import type { Facets } from "@/shared/types/catalog";
import { cn } from "@/lib/utils";

function Filters({ facets, showCategories }: { facets: Facets; showCategories: boolean }) {
  const { params, toggle, update } = useListingNav();
  const activePrice = priceBands.find((band) => band.min * 1 === (params.minPrice ?? -1) && (band.max ?? undefined) === params.maxPrice)?.value;

  return (
    <Accordion type="multiple" defaultValue={["size", "color", "price", "brand"]} className="border-t border-line">
      {showCategories && facets.categories.length > 1 ? (
        <AccordionItem value="category">
          <AccordionTrigger>Category</AccordionTrigger>
          <AccordionContent>
            <ul className="space-y-2.5">
              {facets.categories.map((option) => (
                <li key={option.value}>
                  <button type="button" onClick={() => update({ category: option.value })} className={cn("flex w-full justify-between text-left text-sm hover:text-ink", params.category === option.value ? "font-medium text-ink" : "text-ink-soft")}>
                    {option.label}
                    <span className="text-xs text-faint tabular-nums">{option.count}</span>
                  </button>
                </li>
              ))}
            </ul>
          </AccordionContent>
        </AccordionItem>
      ) : null}

      <AccordionItem value="for">
        <AccordionTrigger>Shop for</AccordionTrigger>
        <AccordionContent>
          <div className="flex gap-2">
            {(["women", "men"] as const).map((audience) => (
              <button
                key={audience}
                type="button"
                aria-pressed={params.for === audience}
                onClick={() => update({ for: params.for === audience ? undefined : audience })}
                className={cn("border px-4 py-2 text-sm capitalize transition-colors", params.for === audience ? "border-ink bg-ink text-paper" : "border-line-strong hover:border-ink")}
              >
                {audience}
              </button>
            ))}
          </div>
        </AccordionContent>
      </AccordionItem>

      {facets.sizes.length > 0 ? (
        <AccordionItem value="size">
          <AccordionTrigger>Size</AccordionTrigger>
          <AccordionContent>
            <div className="flex flex-wrap gap-1.5">
              {facets.sizes.map((option) => {
                const active = params.size.includes(option.value);
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggle("size", option.value)}
                    className={cn("min-w-11 border px-2.5 py-2 text-xs tabular-nums transition-colors", active ? "border-ink bg-ink text-paper" : "border-line-strong hover:border-ink")}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </AccordionContent>
        </AccordionItem>
      ) : null}

      {facets.colors.length > 0 ? (
        <AccordionItem value="color">
          <AccordionTrigger>Colour</AccordionTrigger>
          <AccordionContent>
            <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
              {facets.colors.map((option) => {
                const active = params.color.includes(option.value);
                return (
                  <button key={option.value} type="button" aria-pressed={active} onClick={() => toggle("color", option.value)} className="flex items-center gap-2.5 text-left text-sm">
                    <span
                      className={cn("relative flex size-5 shrink-0 items-center justify-center rounded-full border", active ? "border-ink ring-2 ring-ink ring-offset-2 ring-offset-paper" : "border-black/15")}
                      style={{ background: option.swatch }}
                    >
                      {active ? <Check className="size-3 text-white mix-blend-difference" strokeWidth={2.5} /> : null}
                    </span>
                    <span className={active ? "text-ink" : "text-ink-soft"}>{option.label}</span>
                  </button>
                );
              })}
            </div>
          </AccordionContent>
        </AccordionItem>
      ) : null}

      <AccordionItem value="price">
        <AccordionTrigger>Price</AccordionTrigger>
        <AccordionContent>
          <div className="space-y-2.5" role="radiogroup" aria-label="Price range">
            {priceBands.map((band) => {
              const active = activePrice === band.value;
              return (
                <button
                  key={band.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => update(active ? { minPrice: undefined, maxPrice: undefined } : { minPrice: band.min, maxPrice: band.max ?? undefined })}
                  className="flex items-center gap-2.5 text-sm"
                >
                  <span className={cn("size-4 rounded-full border", active ? "border-[5px] border-ink" : "border-line-strong")} />
                  {band.label}
                </button>
              );
            })}
          </div>
        </AccordionContent>
      </AccordionItem>

      {facets.brands.length > 1 ? (
        <AccordionItem value="brand">
          <AccordionTrigger>Brand</AccordionTrigger>
          <AccordionContent>
            <ul className="space-y-2.5">
              {facets.brands.map((option) => {
                const active = params.brand.includes(option.value);
                return (
                  <li key={option.value}>
                    <button type="button" aria-pressed={active} onClick={() => toggle("brand", option.value)} className="flex w-full items-center gap-2.5 text-left text-sm">
                      <span className={cn("flex size-4 items-center justify-center border", active ? "border-ink bg-ink" : "border-line-strong")}>
                        {active ? <Check className="size-3 text-paper" strokeWidth={2.5} /> : null}
                      </span>
                      <span className="flex-1">{option.label}</span>
                      <span className="text-xs text-faint tabular-nums">{option.count}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </AccordionContent>
        </AccordionItem>
      ) : null}

      {facets.styles.length > 1 ? (
        <AccordionItem value="style">
          <AccordionTrigger>Style</AccordionTrigger>
          <AccordionContent>
            <div className="flex flex-wrap gap-1.5">
              {facets.styles.map((option) => {
                const active = params.style.includes(option.value);
                return (
                  <button key={option.value} type="button" aria-pressed={active} onClick={() => toggle("style", option.value)} className={cn("border px-3 py-1.5 text-xs transition-colors", active ? "border-ink bg-ink text-paper" : "border-line-strong hover:border-ink")}>
                    {option.label}
                  </button>
                );
              })}
            </div>
          </AccordionContent>
        </AccordionItem>
      ) : null}

      <AccordionItem value="sale">
        <AccordionTrigger>Offers</AccordionTrigger>
        <AccordionContent>
          <button type="button" aria-pressed={params.sale} onClick={() => update({ sale: !params.sale })} className="flex items-center gap-2.5 text-sm">
            <span className={cn("flex size-4 items-center justify-center border", params.sale ? "border-ink bg-ink" : "border-line-strong")}>
              {params.sale ? <Check className="size-3 text-paper" strokeWidth={2.5} /> : null}
            </span>
            On sale
          </button>
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  );
}

export function FilterSidebar({ facets, showCategories }: { facets: Facets; showCategories: boolean }) {
  return (
    <aside aria-label="Filters" className="hidden lg:block">
      <div className="sticky top-28">
        <Filters facets={facets} showCategories={showCategories} />
      </div>
    </aside>
  );
}

export function MobileFilters({ facets, showCategories, total }: { facets: Facets; showCategories: boolean; total: number }) {
  const [open, setOpen] = useState(false);
  const { params, clearAll } = useListingNav();
  const active = hasActiveFilters(params);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="flex items-center gap-2 border border-line-strong px-4 py-2.5 text-xs font-medium tracking-[0.12em] uppercase lg:hidden">
        <SlidersHorizontal className="size-4" strokeWidth={1.5} /> Filter{active ? " •" : ""}
      </DialogTrigger>
      <SheetContent side="left" aria-describedby={undefined}>
        <div className="flex h-16 items-center justify-between border-b border-line px-5">
          <DialogTitle className="text-2xl">Filter</DialogTitle>
          <DialogClose className="p-2" aria-label="Close filters">
            <X className="size-5" strokeWidth={1.5} />
          </DialogClose>
        </div>
        <div className="flex-1 overflow-y-auto px-5">
          <Filters facets={facets} showCategories={showCategories} />
        </div>
        <div className="grid grid-cols-2 gap-2 border-t border-line p-4">
          <Button variant="outline" onClick={clearAll} disabled={!active}>
            Clear
          </Button>
          <Button onClick={() => setOpen(false)}>Show {total} results</Button>
        </div>
      </SheetContent>
    </Dialog>
  );
}
