"use client";

import type { Route } from "next";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { SmartImage } from "@/components/ui/smart-image";
import type { CollectionSummary, NavCategory } from "@/shared/types/catalog";

/**
 * Desktop navigation with a full-width mega menu per department. Opens on hover (with a
 * small intent delay) and on keyboard focus; Escape closes it and returns focus. Following
 * any link inside closes it too (event delegation, rather than reading the pathname, which
 * would make every dynamic route's static shell wait for request data).
 */
export function MainNav({ navigation, collections }: { navigation: NavCategory[]; collections: CollectionSummary[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const show = (key: string) => {
    clearTimeout(closeTimer.current);
    setOpen(key);
  };
  const hide = () => {
    clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => setOpen(null), 120);
  };

  const panels: { key: string; label: string; href: string; department?: NavCategory }[] = [
    { key: "new", label: "New In", href: "/products?sort=newest" },
    ...navigation.map((department) => ({ key: department.slug, label: department.name, href: `/products?category=${department.slug}`, department })),
    { key: "collections", label: "Collections", href: "/collections" },
  ];

  return (
    <nav
      aria-label="Main"
      className="hidden lg:block"
      onMouseLeave={hide}
      onClickCapture={(event) => {
        if (event.target instanceof Element && event.target.closest("a")) setOpen(null);
      }}
    >
      <ul className="flex items-center gap-5 xl:gap-7">
        {panels.map((panel) => (
          <li key={panel.key} onMouseEnter={() => (panel.department || panel.key === "collections" ? show(panel.key) : setOpen(null))}>
            <Link
              href={panel.href as Route}
              onFocus={() => (panel.department || panel.key === "collections" ? show(panel.key) : setOpen(null))}
              aria-expanded={panel.department || panel.key === "collections" ? open === panel.key : undefined}
              className={cn("link-underline py-2 text-[0.8125rem] tracking-wide whitespace-nowrap", open === panel.key && "bg-[length:100%_1px]")}
            >
              {panel.label}
            </Link>
          </li>
        ))}
      </ul>

      <div
        className={cn(
          "absolute inset-x-0 top-full border-b border-line bg-paper transition-[opacity,visibility,transform] duration-300 ease-out",
          open && open !== "new" ? "visible translate-y-0 opacity-100" : "invisible -translate-y-1 opacity-0",
        )}
        onMouseEnter={() => open && show(open)}
        onMouseLeave={hide}
      >
        {panels.map((panel) => {
          if (open !== panel.key) return null;
          if (panel.key === "collections") {
            return (
              <div key="collections" className="container-page grid grid-cols-3 gap-6 py-10">
                {collections.map((collection) => (
                  <Link key={collection.slug} href={`/collections/${collection.slug}` as Route} className="group block">
                    <div className="relative aspect-[16/10] overflow-hidden bg-sand">
                      {collection.imageUrl ? (
                        <SmartImage src={collection.imageUrl} alt="" fill sizes="30vw" className="object-cover transition-transform duration-700 ease-out group-hover:scale-[1.03]" />
                      ) : null}
                    </div>
                    <p className="eyebrow mt-4">{collection.eyebrow}</p>
                    <p className="display mt-1 text-2xl">{collection.title}</p>
                  </Link>
                ))}
              </div>
            );
          }
          const department = panel.department!;
          return (
            <div key={panel.key} className="container-page grid grid-cols-12 gap-10 py-10">
              <div className="col-span-3">
                <p className="eyebrow mb-5">{department.name}</p>
                <ul className="space-y-3">
                  <li>
                    <Link href={panel.href as Route} className="link-underline text-sm font-medium">
                      Shop all {department.name.toLowerCase()}
                    </Link>
                  </li>
                  {department.children.map((child) => (
                    <li key={child.slug}>
                      <Link href={`/products?category=${child.slug}` as Route} className="link-underline text-sm text-ink-soft hover:text-ink">
                        {child.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="col-span-9 grid grid-cols-4 gap-4">
                {department.children.slice(0, 4).map((child) => (
                  <Link key={child.slug} href={`/products?category=${child.slug}` as Route} className="group block">
                    <div className="relative aspect-[4/5] overflow-hidden bg-sand">
                      {child.imageUrl ? (
                        <SmartImage src={child.imageUrl} alt="" fill sizes="18vw" className="object-cover transition-transform duration-700 ease-out group-hover:scale-[1.04]" />
                      ) : null}
                    </div>
                    <p className="mt-3 text-sm">{child.name}</p>
                  </Link>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </nav>
  );
}
