import { BadgeCheck } from "lucide-react";
import { getReviews } from "@/server/catalog/catalog.queries";
import { Rating } from "@/components/ui/misc";
import { ReviewForm } from "@/components/product/review-form";
import { formatDate } from "@/lib/utils";

const fitLabels = { small: "Runs small", true: "True to size", large: "Runs large" } as const;

/** Reviews are identical for every visitor, so they are cached and part of the static shell. */
export async function ReviewsSection({ productId, slug }: { productId: string; slug: string }) {
  const { summary, reviews } = await getReviews(productId);
  const fitTotal = summary.fit.small + summary.fit.true + summary.fit.large;
  const dominantFit = fitTotal ? (Object.entries(summary.fit).sort((a, b) => b[1] - a[1])[0]?.[0] as keyof typeof fitLabels) : null;

  return (
    <section id="reviews" aria-labelledby="reviews-heading" className="container-page scroll-mt-28 border-t border-line py-16 lg:py-20">
      <div className="grid gap-12 lg:grid-cols-12">
        <div className="lg:col-span-4">
          <p className="eyebrow">Reviews</p>
          <h2 id="reviews-heading" className="display mt-3 text-5xl">
            {summary.average !== null ? summary.average.toFixed(1) : "No reviews yet"}
          </h2>
          {summary.average !== null ? (
            <>
              <Rating value={summary.average} count={summary.count} size={14} className="mt-3" />
              <dl className="mt-8 space-y-2">
                {([5, 4, 3, 2, 1] as const).map((stars) => {
                  const count = summary.distribution[stars];
                  const width = summary.count ? Math.round((count / summary.count) * 100) : 0;
                  return (
                    <div key={stars} className="flex items-center gap-3 text-xs">
                      <dt className="w-10 shrink-0 tabular-nums text-muted">{stars} star</dt>
                      <dd className="h-1 flex-1 bg-line" aria-label={`${count} reviews with ${stars} stars`}>
                        <div className="h-full bg-ink" style={{ width: `${width}%` }} />
                      </dd>
                      <span className="w-6 text-right tabular-nums text-muted">{count}</span>
                    </div>
                  );
                })}
              </dl>
              {dominantFit ? (
                <p className="mt-6 text-sm">
                  <span className="text-muted">Fit:</span> most say <strong className="font-medium">{fitLabels[dominantFit].toLowerCase()}</strong>
                </p>
              ) : null}
            </>
          ) : (
            <p className="mt-3 text-sm text-muted">Be the first to share your thoughts.</p>
          )}
          <div className="mt-8">
            <ReviewForm productId={productId} slug={slug} />
          </div>
        </div>
        <ul className="divide-y divide-line lg:col-span-7 lg:col-start-6">
          {reviews.map((review) => (
            <li key={review.id} className="py-7 first:pt-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Rating value={review.rating} />
                <time dateTime={review.createdAt} className="text-xs text-muted">
                  {formatDate(review.createdAt)}
                </time>
              </div>
              <h3 className="mt-3 text-base font-medium">{review.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-soft">{review.body}</p>
              <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
                <span>{review.authorName}</span>
                {review.isVerifiedPurchase ? (
                  <span className="flex items-center gap-1 text-success">
                    <BadgeCheck className="size-3.5" strokeWidth={1.5} /> Verified purchase
                  </span>
                ) : null}
                {review.fitFeedback ? <span>{fitLabels[review.fitFeedback as keyof typeof fitLabels]}</span> : null}
              </p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
