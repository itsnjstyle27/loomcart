"use client";

import type { Route } from "next";

import Link from "next/link";
import { useState } from "react";
import { Menu, X } from "lucide-react";
import { Dialog, DialogClose, DialogTitle, DialogTrigger, SheetContent } from "@/components/ui/dialog";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import type { CollectionSummary, NavCategory } from "@/shared/types/catalog";

export function MobileNav({ navigation, collections }: { navigation: NavCategory[]; collections: CollectionSummary[] }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="-ml-2 p-2 lg:hidden" aria-label="Open menu">
        <Menu className="size-5" strokeWidth={1.5} />
      </DialogTrigger>
      <SheetContent side="left" aria-describedby={undefined}>
        <div className="flex h-16 items-center justify-between border-b border-line px-5">
          <DialogTitle className="text-2xl">Menu</DialogTitle>
          <DialogClose className="p-2" aria-label="Close menu">
            <X className="size-5" strokeWidth={1.5} />
          </DialogClose>
        </div>
        <nav aria-label="Mobile" className="flex-1 overflow-y-auto px-5 py-4">
          <Link href={"/products?sort=newest" as Route} onClick={close} className="block border-b border-line py-5 text-xs font-medium tracking-[0.14em] uppercase">
            New in
          </Link>
          <Accordion type="single" collapsible>
            {navigation.map((department) => (
              <AccordionItem key={department.slug} value={department.slug}>
                <AccordionTrigger>{department.name}</AccordionTrigger>
                <AccordionContent>
                  <ul className="space-y-3 pl-1">
                    <li>
                      <Link href={`/products?category=${department.slug}` as Route} onClick={close} className="font-medium text-ink">
                        Shop all
                      </Link>
                    </li>
                    {department.children.map((child) => (
                      <li key={child.slug}>
                        <Link href={`/products?category=${child.slug}` as Route} onClick={close}>
                          {child.name}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </AccordionContent>
              </AccordionItem>
            ))}
            <AccordionItem value="collections">
              <AccordionTrigger>Collections</AccordionTrigger>
              <AccordionContent>
                <ul className="space-y-3 pl-1">
                  {collections.map((collection) => (
                    <li key={collection.slug}>
                      <Link href={`/collections/${collection.slug}` as Route} onClick={close}>
                        {collection.title}
                      </Link>
                    </li>
                  ))}
                </ul>
              </AccordionContent>
            </AccordionItem>
          </Accordion>
          <div className="mt-8 space-y-4 text-sm">
            <Link href="/account" onClick={close} className="block">
              Account
            </Link>
            <Link href="/wishlist" onClick={close} className="block">
              Wishlist
            </Link>
            <Link href="/account/orders" onClick={close} className="block">
              Orders
            </Link>
          </div>
        </nav>
      </SheetContent>
    </Dialog>
  );
}
