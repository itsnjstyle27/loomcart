import { connection } from "next/server";
import { getRecommendations, type RecommendationSet } from "@/server/personalization/recommendation.service";
import type { Surface } from "@/server/personalization/engine/types";
import { getVisitorContext } from "@/server/personalization/visitor-context";
import { RecommendationTracker } from "@/components/recommendations/recommendation-tracker";
import { ProductRail } from "@/components/product/product-rail";
import { ProductCard, ProductCardSkeleton } from "@/components/product/product-card";
import { SectionHeading } from "@/components/ui/misc";
import { logger } from "@/server/observability/logger";

/**
 * Server-rendered recommendation rail (streams inside <Suspense>). The UI consumes the
 * RecommendationService and nothing else; reasons render as a quiet caption, scores never
 * leave the server.
 */
export async function RecommendationSection({
  surface,
  anchorProductIds,
  title,
  eyebrow,
  limit = 8,
  fallbackTitle,
}: {
  surface: Surface;
  anchorProductIds?: string[];
  title: string;
  eyebrow?: string;
  limit?: number;
  fallbackTitle?: string;
}) {
  // Per-request by nature: a fresh request id, live availability and the visitor's profile.
  await connection();
  const { subject } = await getVisitorContext();
  let set: RecommendationSet;
  try {
    set = await getRecommendations({ surface, subject, anchorProductIds, limit });
  } catch (error) {
    // Recommendations are an enhancement: on failure the section disappears, the page stays.
    logger.child("recommendations").error("recommendation section failed", { error, surface });
    return null;
  }
  if (set.items.length === 0) return null;
  const showReasons = set.personalized && surface !== "PRODUCT";
  return (
    <section aria-labelledby={`rec-${surface}`} className="container-page py-14 lg:py-20" data-testid={`recommendations-${surface.toLowerCase()}`} data-algorithm={set.algorithmVersion}>
      <SectionHeading
        eyebrow={eyebrow ?? (set.personalized ? "Picked for you" : "Trending now")}
        title={<span id={`rec-${surface}`}>{set.personalized || !fallbackTitle ? title : fallbackTitle}</span>}
        description={set.personalized && surface === "HOME" ? "Chosen from what you browse, save and buy. It gets sharper the more you shop." : undefined}
      />
      <RecommendationTracker requestId={set.requestId}>
        <ProductRail label={title}>
          {set.items.map((item, index) => (
            <ProductCard key={item.product.id} product={item.product} explanation={showReasons ? item.explanation : undefined} priority={surface === "HOME" && index < 2} />
          ))}
        </ProductRail>
      </RecommendationTracker>
    </section>
  );
}

export function RailSkeleton({ title }: { title: string }) {
  return (
    <section className="container-page py-14 lg:py-20" aria-busy="true" aria-label={`Loading ${title}`}>
      <div className="skeleton mb-3 h-3 w-24" />
      <div className="skeleton mb-8 h-10 w-72" />
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4 lg:gap-6">
        {Array.from({ length: 4 }, (_, index) => (
          <ProductCardSkeleton key={index} />
        ))}
      </div>
    </section>
  );
}
