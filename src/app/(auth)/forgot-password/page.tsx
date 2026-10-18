import type { Metadata } from "next";
import Link from "next/link";
import { ForgotPasswordForm } from "@/components/auth/auth-forms";

export const metadata: Metadata = { title: "Reset your password", robots: { index: false } };

export default function ForgotPasswordPage() {
  return (
    <>
      <h1 className="display text-5xl">Forgot your password?</h1>
      <p className="mt-3 text-sm text-muted">Enter your email and we will send a link to choose a new one.</p>
      <div className="mt-10">
        <ForgotPasswordForm />
      </div>
      <p className="mt-10 text-sm">
        <Link href="/login" className="underline underline-offset-4">
          Back to sign in
        </Link>
      </p>
    </>
  );
}
