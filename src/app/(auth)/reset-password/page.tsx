import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ResetPasswordForm } from "@/components/auth/auth-forms";
import { FormAlert } from "@/components/ui/field";

export const metadata: Metadata = { title: "Choose a new password", robots: { index: false }, referrer: "no-referrer" };

export default function ResetPasswordPage({ searchParams }: PageProps<"/reset-password">) {
  return (
    <>
      <h1 className="display text-5xl">Choose a new password</h1>
      <p className="mt-3 text-sm text-muted">This signs you out on every other device.</p>
      <div className="mt-10">
        <Suspense fallback={<div className="skeleton h-60" />}>
          {searchParams.then((params) =>
            typeof params.token === "string" && params.token.length >= 20 ? (
              <ResetPasswordForm token={params.token} />
            ) : (
              <FormAlert>
                This link is incomplete.{" "}
                <Link href="/forgot-password" className="underline">
                  Request a new one
                </Link>
                .
              </FormAlert>
            ),
          )}
        </Suspense>
      </div>
    </>
  );
}
