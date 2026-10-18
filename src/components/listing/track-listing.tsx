"use client";

import { useEffect } from "react";
import { track } from "@/lib/tracking";

/** Records category/brand browsing and searches once per distinct listing state. */
export function TrackListing({ category, brand, query, total }: { category?: string; brand?: string; query?: string; total: number }) {
  useEffect(() => {
    if (query) track({ type: "SEARCH", query, resultCount: total });
    else if (category) track({ type: "CATEGORY_VIEW", categorySlug: category });
    if (brand) track({ type: "BRAND_VIEW", brandSlug: brand });
  }, [category, brand, query, total]);
  return null;
}
