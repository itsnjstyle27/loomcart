import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { LoginForm } from "@/components/auth/auth-forms";
import { safeNextPath } from "@/shared/schemas/auth";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <>
      <p className="eyebrow">Welcome back</p>
      <h1 className="display mt-3 text-5xl">Sign in</h1>
      <p className="mt-3 text-sm text-muted">Your bag, wishlist and recently viewed come with you.</p>
      <div className="mt-10">
        <Suspense fallback={<div className="skeleton h-72" />}>
          {searchParams.then((params) => {
            const next = safeNextPath(typeof params.next === "string" ? params.next : undefined, "/account");
            const notice = params.reset ? "Your password has been changed. Sign in with your new password." : undefined;
            return <LoginForm next={next} notice={notice} />;
          })}
        </Suspense>
      </div>
      <p className="mt-10 text-sm">
        New to LoomCart?{" "}
        <Link href="/register" className="underline underline-offset-4">
          Create an account
        </Link>
      </p>
    </>
  );
}
