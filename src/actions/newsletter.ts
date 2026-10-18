"use server";

import { subscribe } from "@/server/newsletter/newsletter.service";
import { requestMeta } from "@/server/auth/session";
import { errorState } from "@/actions/form-state";

export type NewsletterState = { status: "idle" | "success" } | { status: "error"; message: string };

export async function subscribeToNewsletter(_previous: NewsletterState, formData: FormData): Promise<NewsletterState> {
  try {
    const meta = await requestMeta();
    await subscribe(formData.get("email"), String(formData.get("source") ?? "site"), meta.ip ?? "unknown");
    return { status: "success" };
  } catch (error) {
    const state = errorState(error);
    return { status: "error", message: state.status === "error" ? state.message : "Please try again." };
  }
}
