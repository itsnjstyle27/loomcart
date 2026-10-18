"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { Star } from "lucide-react";
import { submitReviewAction, type ReviewFormState } from "@/actions/reviews";
import { useShop } from "@/components/shop/shop-store";
import { Button } from "@/components/ui/button";
import { Field, FormAlert, Input, Textarea } from "@/components/ui/field";
import { cn } from "@/lib/utils";

export function ReviewForm({ productId, slug }: { productId: string; slug: string }) {
  const user = useShop((state) => state.user);
  const ready = useShop((state) => state.ready);
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<ReviewFormState, FormData>(submitReviewAction.bind(null, productId), { status: "idle" });
  const [rating, setRating] = useState(0);
  const [hover, setHover] = useState(0);

  if (!ready) return null;
  if (!user) {
    return (
      <p className="text-sm text-muted">
        <Link href={`/login?next=${encodeURIComponent(`/products/${slug}#reviews`)}`} className="text-ink underline underline-offset-4">
          Sign in
        </Link>{" "}
        to share your thoughts.
      </p>
    );
  }
  if (state.status === "success") return <FormAlert tone="success">{state.message}</FormAlert>;
  if (!open) {
    return (
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Write a review
      </Button>
    );
  }
  const errors = state.status === "error" ? state.fieldErrors ?? {} : {};
  return (
    <form action={action} className="max-w-xl space-y-5">
      {state.status === "error" && !Object.keys(errors).length ? <FormAlert>{state.message}</FormAlert> : null}
      <fieldset>
        <legend className="mb-2 text-xs font-medium tracking-wide text-ink-soft">Your rating</legend>
        <div className="flex gap-1" role="radiogroup" aria-label="Rating" onMouseLeave={() => setHover(0)}>
          {[1, 2, 3, 4, 5].map((value) => (
            <button key={value} type="button" role="radio" aria-checked={rating === value} aria-label={`${value} star${value > 1 ? "s" : ""}`} onClick={() => setRating(value)} onMouseEnter={() => setHover(value)} className="p-0.5">
              <Star className={cn("size-6 transition-colors", (hover || rating) >= value ? "fill-ink text-ink" : "text-line-strong")} strokeWidth={1.25} />
            </button>
          ))}
        </div>
        <input type="hidden" name="rating" value={rating || ""} />
        {errors.rating ? <p className="mt-1.5 text-xs text-danger">{errors.rating[0]}</p> : null}
      </fieldset>
      <Field id="review-title" label="Title" error={errors.title}>
        <Input id="review-title" name="title" maxLength={120} defaultValue={state.values?.title} aria-invalid={Boolean(errors.title)} />
      </Field>
      <Field id="review-body" label="Review" error={errors.body}>
        <Textarea id="review-body" name="body" maxLength={2000} defaultValue={state.values?.body} aria-invalid={Boolean(errors.body)} />
      </Field>
      <fieldset>
        <legend className="mb-2 text-xs font-medium tracking-wide text-ink-soft">How does it fit? (optional)</legend>
        <div className="flex gap-4 text-sm">
          {[
            ["small", "Runs small"],
            ["true", "True to size"],
            ["large", "Runs large"],
          ].map(([value, label]) => (
            <label key={value} className="flex items-center gap-2">
              <input type="radio" name="fitFeedback" value={value} defaultChecked={state.values?.fitFeedback === value} className="accent-ink" />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex gap-2">
        <Button type="submit" loading={pending}>
          Submit review
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
