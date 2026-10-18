import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { verifyEmail } from "@/server/auth/auth.service";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Confirm your email", robots: { index: false }, referrer: "no-referrer" };

/**
 * The token is consumed by a POST (Server Action), not by rendering the GET: corporate mail
 * scanners pre-fetch links, and a GET that changes state would let them confirm addresses.
 */
async function confirm(formData: FormData) {
  "use server";
  const token = formData.get("token");
  const ok = typeof token === "string" ? await verifyEmail(token) : false;
  redirect(ok ? "/verify-email?status=confirmed" : "/verify-email?status=expired");
}

export default function VerifyEmailPage({ searchParams }: PageProps<"/verify-email">) {
  return (
    <Suspense fallback={<div className="skeleton h-40" />}>
      {searchParams.then((params) => {
        if (params.status === "confirmed") {
          return (
            <>
              <h1 className="display text-5xl">Email confirmed</h1>
              <p className="mt-3 text-sm text-muted">Thank you. Your account is all set.</p>
              <Button asChild className="mt-10">
                <Link href="/account">Go to your account</Link>
              </Button>
            </>
          );
        }
        if (params.status === "expired" || typeof params.token !== "string") {
          return (
            <>
              <h1 className="display text-5xl">This link has expired</h1>
              <p className="mt-3 text-sm text-muted">Confirmation links last 24 hours and work once. You can send a new one from your account.</p>
              <Button asChild variant="secondary" className="mt-10">
                <Link href="/account">Go to your account</Link>
              </Button>
            </>
          );
        }
        return (
          <form action={confirm}>
            <h1 className="display text-5xl">Confirm your email</h1>
            <p className="mt-3 text-sm text-muted">One click and you are done.</p>
            <input type="hidden" name="token" value={params.token} />
            <Button type="submit" size="lg" className="mt-10 w-full">
              Confirm my email
            </Button>
          </form>
        );
      })}
    </Suspense>
  );
}
