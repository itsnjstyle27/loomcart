/**
 * Inspect what the recommender would show someone, and why.
 *
 *   pnpm recs:explain demo@loomcart.test            # signed-in customer (HOME surface)
 *   pnpm recs:explain demo@loomcart.test PRODUCT boxy-heavyweight-tee
 *   pnpm recs:explain --anonymous                   # cold start
 *
 * Prints the derived preference profile and the ranked list with reasons; useful when tuning
 * weights and when demonstrating the system.
 */
import "dotenv/config";
import { prisma } from "@/server/db/client";
import { getProfileSummary } from "@/server/personalization/preference.service";
import { getRecommendations } from "@/server/personalization/recommendation.service";
import type { Surface } from "@/server/personalization/engine/types";
import { formatMoney } from "@/shared/money";

async function main() {
  const [target = "--anonymous", surfaceArg = "HOME", anchorSlug] = process.argv.slice(2);
  const surface = surfaceArg.toUpperCase() as Surface;
  let userId: string | null = null;
  if (target !== "--anonymous") {
    const user = await prisma.user.findUnique({ where: { email: target.toLowerCase() }, select: { id: true, name: true } });
    if (!user) throw new Error(`No user ${target}`);
    userId = user.id;
    const profile = await getProfileSummary(user.id);
    console.log(`\nProfile for ${user.name}`);
    console.log(`  categories: ${profile?.topCategories.join(", ") || "—"}`);
    console.log(`  styles:     ${profile?.topStyles.join(", ") || "—"}`);
    console.log(`  brands:     ${profile?.topBrands.join(", ") || "—"}`);
    console.log(`  colours:    ${profile?.topColors.join(", ") || "—"}`);
    console.log(`  sizes:      ${profile?.topSizes.join(", ") || "—"}`);
    console.log(`  price:      ${profile?.priceCenterMinor ? formatMoney(profile.priceCenterMinor) : "—"}  signal mass ${profile?.signalMass.toFixed(2)}`);
  }
  const anchor = anchorSlug ? await prisma.product.findUnique({ where: { slug: anchorSlug }, select: { id: true } }) : null;
  const set = await getRecommendations({
    surface,
    subject: { userId, sessionId: userId ? null : "explain-anonymous" },
    anchorProductIds: anchor ? [anchor.id] : [],
    limit: 12,
  });
  console.log(`\n${surface} recommendations (${set.algorithmVersion}, personalised: ${set.personalized})`);
  for (const item of set.items) {
    console.log(`  ${String(item.position).padStart(2)}. ${item.product.name.padEnd(32)} ${item.product.category.name.padEnd(22)} ${item.reason.padEnd(30)} ${item.explanation}`);
  }
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error: unknown) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
