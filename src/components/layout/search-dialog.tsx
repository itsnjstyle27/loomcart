"use client";

import type { Route } from "next";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Search, X } from "lucide-react";
import { Dialog, DialogClose, DialogTitle, DialogTrigger, SheetContent } from "@/components/ui/dialog";
import { SmartImage } from "@/components/ui/smart-image";
import { apiFetch } from "@/lib/api-client";
import { formatMoney } from "@/shared/money";
import type { SearchSuggestion } from "@/shared/types/catalog";
import { cn } from "@/lib/utils";

const popular = ["Oversized tee", "Cargo pants", "Linen", "White sneakers", "Overcoat"];

/**
 * Search overlay with type-ahead suggestions (products, categories, brands). Requests are
 * debounced and cancelled when superseded; arrow keys + Enter navigate (ARIA combobox).
 */
export function SearchDialog() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchSuggestion[]>([]);
  const [active, setActive] = useState(-1);
  const [loading, setLoading] = useState(false);
  const listId = useId();
  const controller = useRef<AbortController | null>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.key === "k" && (event.metaKey || event.ctrlKey)) || (event.key === "/" && !(event.target instanceof HTMLInputElement) && !(event.target instanceof HTMLTextAreaElement))) {
        event.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) return;
    const timer = setTimeout(async () => {
      controller.current?.abort();
      const current = new AbortController();
      controller.current = current;
      setLoading(true);
      try {
        const data = await apiFetch<{ suggestions: SearchSuggestion[] }>(`/api/search/suggest?q=${encodeURIComponent(term)}`, { signal: current.signal });
        setResults(data.suggestions);
        setActive(-1);
      } catch {
        /* aborted or offline: keep previous suggestions */
      } finally {
        if (controller.current === current) setLoading(false);
      }
    }, 160);
    return () => clearTimeout(timer);
  }, [query]);

  // Short queries show the "popular searches" panel; stale results are simply not rendered.
  const visible = query.trim().length >= 2 ? results : [];

  const go = (href: string) => {
    setOpen(false);
    setQuery("");
    router.push(href as Route);
  };
  const submit = () => {
    const chosen = visible[active];
    if (chosen) return go(chosen.href);
    if (query.trim()) go(`/search?q=${encodeURIComponent(query.trim())}`);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="inline-flex size-10 items-center justify-center hover:opacity-70" aria-label="Search (press /)">
        <Search className="size-[1.15rem]" strokeWidth={1.5} />
      </DialogTrigger>
      <SheetContent side="top" className="max-h-[85dvh]" aria-describedby={undefined}>
        <DialogTitle className="sr-only">Search the store</DialogTitle>
        <div className="container-page py-6 sm:py-10">
          <form
            role="search"
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
            className="flex items-center gap-4 border-b border-ink pb-3"
          >
            <Search className="size-5 shrink-0" strokeWidth={1.5} />
            <input
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  setActive((index) => Math.min(index + 1, visible.length - 1));
                } else if (event.key === "ArrowUp") {
                  event.preventDefault();
                  setActive((index) => Math.max(index - 1, -1));
                }
              }}
              placeholder="Search tees, cargos, linen, sneakers…"
              aria-label="Search products"
              role="combobox"
              aria-expanded={visible.length > 0}
              aria-controls={listId}
              aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
              aria-autocomplete="list"
              className="display min-w-0 flex-1 bg-transparent text-3xl outline-none placeholder:text-faint sm:text-5xl"
              maxLength={100}
            />
            {loading ? <span className="size-4 animate-spin rounded-full border border-ink border-r-transparent" aria-hidden /> : null}
            <DialogClose className="p-2" aria-label="Close search">
              <X className="size-5" strokeWidth={1.5} />
            </DialogClose>
          </form>

          {visible.length > 0 ? (
            <ul id={listId} role="listbox" className="mt-6 grid gap-1 sm:grid-cols-2">
              {visible.map((result, index) => (
                <li key={`${result.kind}-${result.href}`} id={`${listId}-${index}`} role="option" aria-selected={active === index}>
                  <button
                    type="button"
                    onClick={() => go(result.href)}
                    onMouseEnter={() => setActive(index)}
                    className={cn("flex w-full items-center gap-4 px-3 py-2.5 text-left transition-colors", active === index ? "bg-sand" : "hover:bg-sand/60")}
                  >
                    {result.kind === "product" ? (
                      <span className="relative size-14 shrink-0 overflow-hidden bg-sand">
                        {result.imageUrl ? <SmartImage src={result.imageUrl} alt="" fill sizes="56px" className="object-cover" /> : null}
                      </span>
                    ) : (
                      <span className="eyebrow w-14 shrink-0 text-center">{result.kind}</span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm">{result.label}</span>
                      {result.kind === "product" ? <span className="text-xs text-muted">{formatMoney(result.priceMinor)}</span> : null}
                    </span>
                    <ArrowRight className="size-4 text-faint" strokeWidth={1.5} />
                  </button>
                </li>
              ))}
            </ul>
          ) : query.trim().length >= 2 && !loading ? (
            <p className="mt-6 text-sm text-muted">No quick matches. Press Enter to search everything.</p>
          ) : (
            <div className="mt-8">
              <p className="eyebrow mb-4">Popular searches</p>
              <div className="flex flex-wrap gap-2">
                {popular.map((term) => (
                  <button key={term} type="button" onClick={() => go(`/search?q=${encodeURIComponent(term)}`)} className="border border-line-strong px-4 py-2 text-sm transition-colors hover:border-ink">
                    {term}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </SheetContent>
    </Dialog>
  );
}
