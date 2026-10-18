"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";
import { logoutAction } from "@/actions/auth";
import { cn } from "@/lib/utils";

const items = [
  { href: "/account", label: "Overview" },
  { href: "/account/orders", label: "Orders" },
  { href: "/wishlist", label: "Wishlist" },
  { href: "/account/addresses", label: "Addresses" },
  { href: "/account/recently-viewed", label: "Recently viewed" },
  { href: "/account/preferences", label: "Style profile" },
  { href: "/account/profile", label: "Profile" },
  { href: "/account/security", label: "Security" },
] as const;

/**
 * Account navigation. The links are part of the static shell; only the active highlight
 * depends on the URL, so that part streams in behind its own Suspense boundary (reading the
 * pathname outside one would hold back the shell of dynamic routes like an order page).
 */
export function AccountNav() {
  return (
    <Suspense fallback={<NavList active={null} />}>
      <ActiveAccountNav />
    </Suspense>
  );
}

function ActiveAccountNav() {
  const pathname = usePathname();
  const active = items.find((item) => (item.href === "/account" ? pathname === item.href : pathname.startsWith(item.href)))?.href ?? null;
  return <NavList active={active} />;
}

function NavList({ active }: { active: string | null }) {
  return (
    <nav aria-label="Account" className="scrollbar-none -mx-4 overflow-x-auto px-4 lg:mx-0 lg:overflow-visible lg:px-0">
      <ul className="flex gap-1 whitespace-nowrap lg:flex-col lg:gap-0.5">
        {items.map((item) => (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={active === item.href ? "page" : undefined}
              className={cn("block px-3 py-2 text-sm transition-colors lg:px-0 lg:py-2.5", active === item.href ? "bg-ink text-paper lg:bg-transparent lg:font-medium lg:text-ink" : "text-ink-soft hover:text-ink")}
            >
              {item.label}
            </Link>
          </li>
        ))}
        <li className="lg:mt-6 lg:border-t lg:border-line lg:pt-4">
          <form action={logoutAction}>
            <button type="submit" className="block px-3 py-2 text-sm text-muted hover:text-ink lg:px-0" data-testid="sign-out">
              Sign out
            </button>
          </form>
        </li>
      </ul>
    </nav>
  );
}
