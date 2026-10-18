"use client";

import { useActionState } from "react";
import { resendVerificationAction } from "@/actions/auth";
import type { FormState } from "@/actions/form-state";

export function VerifyEmailBanner() {
  const [state, action, pending] = useActionState<FormState>(resendVerificationAction, { status: "idle" });
  return (
    <div className="mb-10 flex flex-wrap items-center justify-between gap-3 border-l-2 border-warning bg-warning-soft px-5 py-4 text-sm">
      <p>{state.status === "success" ? state.message : state.status === "error" ? state.message : "Please confirm your email address. Check your inbox for the link."}</p>
      {state.status !== "success" ? (
        <form action={action}>
          <button type="submit" disabled={pending} className="text-xs font-medium underline underline-offset-4 disabled:opacity-50">
            {pending ? "Sending…" : "Resend link"}
          </button>
        </form>
      ) : null}
    </div>
  );
}
