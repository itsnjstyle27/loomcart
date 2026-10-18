"use server";

import { getCurrentUser } from "@/server/auth/session";
import { submitReview } from "@/server/reviews/review.service";
import { errorState, echo, type FormState } from "@/actions/form-state";

type ReviewValues = { rating: string; title: string; body: string; fitFeedback: string };
export type ReviewFormState = FormState<ReviewValues>;

export async function submitReviewAction(productId: string, _previous: ReviewFormState, formData: FormData): Promise<ReviewFormState> {
  const values = echo(formData, ["rating", "title", "body", "fitFeedback"] as const);
  const user = await getCurrentUser();
  if (!user) return { status: "error", message: "Please sign in to write a review.", values };
  try {
    await submitReview(user.id, productId, {
      rating: formData.get("rating"),
      title: formData.get("title"),
      body: formData.get("body"),
      fitFeedback: formData.get("fitFeedback") || null,
    });
    return { status: "success", message: "Thank you, your review is live." };
  } catch (error) {
    return errorState(error, values);
  }
}
