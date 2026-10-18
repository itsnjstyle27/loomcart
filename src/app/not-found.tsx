import type { Route } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main id="main" className="flex min-h-dvh flex-col items-center justify-center px-6 text-center">
      <Link href="/" className="display absolute top-8 text-3xl">
        LoomCart
      </Link>
      <p className="eyebrow">Error 404</p>
      <h1 className="display mt-4 text-6xl sm:text-7xl">
        Not quite <em>right.</em>
      </h1>
      <p className="mt-5 max-w-md text-sm leading-relaxed text-muted">The page you were looking for has moved, sold out for good, or never existed.</p>
      <div className="mt-10 flex flex-wrap justify-center gap-3">
        <Button asChild>
          <Link href="/">Back to the store</Link>
        </Button>
        <Button asChild variant="secondary">
          <Link href={"/products?sort=newest" as Route}>See new arrivals</Link>
        </Button>
      </div>
    </main>
  );
}
