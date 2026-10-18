"use client";

import { useActionState } from "react";
import { ArrowRight, Check } from "lucide-react";
import { subscribeToNewsletter, type NewsletterState } from "@/actions/newsletter";
import { cn } from "@/lib/utils";

const initial: NewsletterState = { status: "idle" };

/** Server Action form: works before hydration (progressive enhancement). */
export function NewsletterForm({ source, tone = "light" }: { source: string; tone?: "light" | "dark" }) {
  const [state, action, pending] = useActionState(subscribeToNewsletter, initial);
  if (state.status === "success") {
    return (
      <p className="flex items-center gap-2 text-sm" role="status">
        <Check className="size-4" strokeWidth={1.5} /> You are on the list. Thank you.
      </p>
    );
  }
  return (
    <form action={action} className="w-full">
      <input type="hidden" name="source" value={source} />
      <div className={cn("flex items-center border-b", tone === "dark" ? "border-paper/50" : "border-ink")}>
        <label htmlFor={`newsletter-${source}`} className="sr-only">
          Email address
        </label>
        <input
          id={`newsletter-${source}`}
          name="email"
          type="email"
          required
          autoComplete="email"
          placeholder="Your email address"
          className={cn("min-w-0 flex-1 bg-transparent py-3 text-sm outline-none", tone === "dark" ? "placeholder:text-paper/50" : "placeholder:text-faint")}
          aria-invalid={state.status === "error"}
          aria-describedby={state.status === "error" ? `newsletter-${source}-error` : undefined}
        />
        <button type="submit" disabled={pending} className="flex items-center gap-2 py-3 pl-4 text-xs font-medium tracking-[0.14em] uppercase disabled:opacity-50">
          {pending ? "Joining…" : "Subscribe"} <ArrowRight className="size-4" strokeWidth={1.5} />
        </button>
      </div>
      {state.status === "error" ? (
        <p id={`newsletter-${source}-error`} role="alert" className="mt-2 text-xs text-danger">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
