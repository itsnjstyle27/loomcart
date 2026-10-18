import { z } from "zod";
import { prisma, transaction } from "@/server/db/client";
import { NotFoundError, ValidationError } from "@/server/errors";
import { invalidateReviews } from "@/server/cache/invalidation";
import { enforceRateLimit, policies } from "@/server/security/rate-limit";

/**
 * Reviews. One per customer per product (editable). "Verified purchase" is derived from
 * paid orders, never from client input. The product's rating aggregate (sum, count) is
 * updated in the same transaction, so listing pages never run AVG() over the review table.
 */
export const reviewSchema = z.object({
  rating: z.coerce.number().int().min(1, "Choose a rating.").max(5),
  title: z.string().trim().min(2, "Add a short title.").max(120),
  body: z.string().trim().min(10, "Tell others a little more (10+ characters).").max(2_000),
  fitFeedback: z.enum(["small", "true", "large"]).optional().nullable(),
});

export async function submitReview(userId: string, productId: string, input: unknown) {
  const parsed = reviewSchema.safeParse(input);
  if (!parsed.success) throw ValidationError.fromZod(parsed.error);
  await enforceRateLimit(policies.review, userId);
  const data = parsed.data;

  const product = await prisma.product.findFirst({ where: { id: productId, status: "ACTIVE" }, select: { id: true } });
  if (!product) throw new NotFoundError("Product");
  const purchased = await prisma.orderItem.count({
    where: { productId, order: { userId, status: { in: ["PAID", "PROCESSING", "SHIPPED", "DELIVERED"] } } },
  });

  await transaction(async (tx) => {
    const existing = await tx.review.findUnique({ where: { productId_userId: { productId, userId } }, select: { rating: true, status: true } });
    await tx.review.upsert({
      where: { productId_userId: { productId, userId } },
      create: { productId, userId, ...data, fitFeedback: data.fitFeedback ?? null, isVerifiedPurchase: purchased > 0 },
      update: { ...data, fitFeedback: data.fitFeedback ?? null, isVerifiedPurchase: purchased > 0 },
    });
    const wasCounted = existing?.status === "PUBLISHED";
    await tx.product.update({
      where: { id: productId },
      data: wasCounted ? { ratingSum: { increment: data.rating - existing.rating } } : { ratingSum: { increment: data.rating }, ratingCount: { increment: 1 } },
    });
  });
  invalidateReviews(productId);
}

export async function getUserReview(userId: string, productId: string) {
  return prisma.review.findUnique({
    where: { productId_userId: { productId, userId } },
    select: { rating: true, title: true, body: true, fitFeedback: true },
  });
}
