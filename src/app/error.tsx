"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";

/**
 * Route-level error boundary. Shows the error digest (the id the server logged with the full
 * stack) so a support request can be correlated, but never the error message itself.
 */
export default function ErrorBoundary({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main id="main" className="flex min-h-[70vh] flex-col items-center justify-center px-6 text-center">
      <p className="eyebrow">Something went wrong</p>
      <h1 className="display mt-4 text-5xl sm:text-6xl">We dropped a stitch.</h1>
      <p className="mt-5 max-w-md text-sm leading-relaxed text-muted">An unexpected error stopped this page from loading. It has been logged; please try again.</p>
      {error.digest ? <p className="mt-3 font-mono text-xs text-faint">Reference {error.digest}</p> : null}
      <div className="mt-10 flex gap-3">
        <Button onClick={() => reset()}>Try again</Button>
        <Button asChild variant="secondary">
          <Link href="/">Go home</Link>
        </Button>
      </div>
    </main>
  );
}
