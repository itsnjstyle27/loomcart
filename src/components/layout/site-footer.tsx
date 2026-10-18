import type { Route } from "next";
import Link from "next/link";
import { NewsletterForm } from "@/components/layout/newsletter-form";
import { siteConfig } from "@/shared/site";

const columns = [
  {
    title: "Shop",
    links: [
      { label: "New in", href: "/products?sort=newest" },
      { label: "Clothing", href: "/products?category=clothing" },
      { label: "Footwear", href: "/products?category=footwear" },
      { label: "Accessories", href: "/products?category=accessories" },
      { label: "Sale", href: "/products?sale=1" },
    ],
  },
  {
    title: "Collections",
    links: [
      { label: "The Street Edit", href: "/collections/the-street-edit" },
      { label: "Quiet Tailoring", href: "/collections/quiet-tailoring" },
      { label: "Summer in Linen", href: "/collections/summer-linen" },
    ],
  },
  {
    title: "Help",
    links: [
      { label: "Your account", href: "/account" },
      { label: "Order tracking", href: "/account/orders" },
      { label: "Shipping & returns", href: "/help/shipping-returns" },
      { label: "Size guide", href: "/help/size-guide" },
    ],
  },
];

export function SiteFooter() {
  return (
    <footer className="mt-24 border-t border-line bg-paper">
      <div className="container-page grid gap-14 py-16 lg:grid-cols-12 lg:py-20">
        <div className="lg:col-span-5">
          <p className="display text-4xl leading-tight sm:text-5xl">
            Fewer things,
            <br />
            <em>better chosen.</em>
          </p>
          <p className="mt-5 max-w-sm text-sm leading-relaxed text-muted">
            Notes on new arrivals, restocks and the occasional edit. One email, every other week.
          </p>
          <div className="mt-6 max-w-md">
            <NewsletterForm source="footer" />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-10 sm:grid-cols-3 lg:col-span-6 lg:col-start-7">
          {columns.map((column) => (
            <div key={column.title}>
              <p className="eyebrow mb-5">{column.title}</p>
              <ul className="space-y-3 text-sm">
                {column.links.map((link) => (
                  <li key={link.href}>
                    <Link href={link.href as Route} className="link-underline text-ink-soft hover:text-ink">
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
      <div className="border-t border-line">
        <div className="container-page flex flex-col gap-3 py-6 text-xs text-muted sm:flex-row sm:items-center sm:justify-between">
          <p>© {siteConfig.name}. A portfolio project; no real orders are fulfilled.</p>
          <p className="flex items-center gap-3">
            <span>Secure payments by Razorpay</span>
            <span aria-hidden>·</span>
            <span>Cards</span>
            <span aria-hidden>·</span>
            <span>UPI</span>
            <span aria-hidden>·</span>
            <span>Netbanking</span>
          </p>
        </div>
      </div>
    </footer>
  );
}
