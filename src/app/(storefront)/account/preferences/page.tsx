import type { Metadata } from "next";
import { Suspense } from "react";
import { requireUserPage } from "@/server/auth/session";
import { getProfileSummary } from "@/server/personalization/preference.service";
import { getNavigation } from "@/server/catalog/catalog.queries";
import { AccountHeading, AccountSkeleton } from "@/components/account/account-ui";
import { ResetPersonalization } from "@/components/account/reset-personalization";
import { colorFamilyLabel, colorFamilies } from "@/shared/color-family";
import { formatMoney } from "@/shared/money";
import { formatDateTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Style profile", robots: { index: false } };

function Chips({ items, empty }: { items: { label: string; swatch?: string }[]; empty: string }) {
  if (items.length === 0) return <p className="text-sm text-muted">{empty}</p>;
  return (
    <ul className="flex flex-wrap gap-2">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-2 border border-line-strong bg-canvas px-3.5 py-2 text-sm capitalize">
          {item.swatch ? <span className="size-3 rounded-full border border-black/10" style={{ background: item.swatch }} /> : null}
          {item.label}
        </li>
      ))}
    </ul>
  );
}

/**
 * Transparency page: what the recommender has learned (derived only from behaviour) and a
 * one-click reset. Raw weights and scores are not shown; the ranked themes are.
 */
async function Preferences() {
  const user = await requireUserPage("/account/preferences");
  const [profile, navigation] = await Promise.all([getProfileSummary(user.id), getNavigation()]);
  const categoryNames = new Map(navigation.flatMap((department) => [[department.slug, department.name] as const, ...department.children.map((child) => [child.slug, child.name] as const)]));
  return (
    <>
      <AccountHeading
        title="Your style profile"
        description="Learned from what you view, save, add to your bag and buy. We never ask you to fill it in, and you can reset it whenever you like."
      />
      <div className="space-y-10">
        <section>
          <h2 className="mb-4 text-xs font-medium tracking-[0.14em] uppercase">Styles you gravitate to</h2>
          <Chips items={(profile?.topStyles ?? []).map((style) => ({ label: style }))} empty="Browse a little and this will fill in." />
        </section>
        <section>
          <h2 className="mb-4 text-xs font-medium tracking-[0.14em] uppercase">Categories</h2>
          <Chips items={(profile?.topCategories ?? []).map((slug) => ({ label: categoryNames.get(slug) ?? slug.replaceAll("-", " ") }))} empty="No favourites yet." />
        </section>
        <section>
          <h2 className="mb-4 text-xs font-medium tracking-[0.14em] uppercase">Colours</h2>
          <Chips items={(profile?.topColors ?? []).map((slug) => ({ label: colorFamilyLabel(slug), swatch: colorFamilies.find((family) => family.slug === slug)?.swatch }))} empty="No colour leanings yet." />
        </section>
        <div className="grid gap-10 sm:grid-cols-2">
          <section>
            <h2 className="mb-4 text-xs font-medium tracking-[0.14em] uppercase">Sizes you pick</h2>
            <Chips items={(profile?.topSizes ?? []).map((size) => ({ label: size }))} empty="We will learn this from your bag." />
          </section>
          <section>
            <h2 className="mb-4 text-xs font-medium tracking-[0.14em] uppercase">Typical price point</h2>
            <p className="display text-3xl">{profile?.priceCenterMinor ? formatMoney(profile.priceCenterMinor) : "—"}</p>
          </section>
        </div>
        <section className="border-t border-line pt-8">
          <p className="text-xs text-muted">
            {profile ? `Based on ${profile.eventCount} interactions · updated ${formatDateTime(profile.updatedAt)}` : "No activity yet."} Recent activity counts more: interest fades with a three-week half-life.
          </p>
          <div className="mt-6">
            <ResetPersonalization />
          </div>
        </section>
      </div>
    </>
  );
}

export default function PreferencesPage() {
  return (
    <Suspense fallback={<AccountSkeleton />}>
      <Preferences />
    </Suspense>
  );
}
