import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowUpRight } from "lucide-react";
import { requireAdminPage } from "@/server/auth/session";
import { logoutAction } from "@/actions/auth";
import { AdminNav } from "@/components/admin/admin-nav";
import { AdminSkeleton } from "@/components/admin/admin-ui";

export const metadata: Metadata = {
  title: { default: "Back office", template: "%s · LoomCart admin" },
  robots: { index: false, follow: false },
};

/**
 * Back-office shell. The gate runs before any admin markup is produced, and answers 404 to
 * anyone without back-office permissions so the area is not discoverable. Layouts are not
 * re-rendered on client navigation, so every page (and every action and API route) checks
 * authorization again itself.
 */
export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <Suspense
      fallback={
        <div className="min-h-dvh bg-paper lg:grid lg:grid-cols-[15rem_1fr]">
          <div className="h-28 bg-ink lg:h-dvh" />
          <div className="px-4 py-10 sm:px-6 lg:px-10">
            <AdminSkeleton />
          </div>
        </div>
      }
    >
      <AdminShell>{children}</AdminShell>
    </Suspense>
  );
}

async function AdminShell({ children }: { children: React.ReactNode }) {
  const user = await requireAdminPage();
  return (
    <div className="min-h-dvh bg-paper lg:grid lg:grid-cols-[15rem_1fr]">
      <aside className="flex flex-col bg-ink text-paper lg:sticky lg:top-0 lg:h-dvh">
        <div className="flex items-center justify-between gap-4 px-4 pt-4 pb-3 lg:block lg:px-5 lg:pt-7 lg:pb-6">
          <Link href="/admin" className="block">
            <span className="display text-2xl leading-none">LoomCart</span>
            <span className="mt-1 block text-2xs tracking-[0.16em] text-paper/50 uppercase">Back office</span>
          </Link>
          <Link href="/" className="inline-flex items-center gap-1 text-xs text-paper/60 hover:text-paper lg:hidden">
            Store <ArrowUpRight className="size-3.5" aria-hidden />
          </Link>
        </div>
        <div className="px-4 pb-3 lg:px-2">
          <AdminNav />
        </div>
        <div className="mt-auto hidden border-t border-paper/10 px-5 py-5 text-xs lg:block">
          <p className="truncate font-medium text-paper">{user.name}</p>
          <p className="truncate text-paper/50">{user.email}</p>
          <div className="mt-4 flex items-center justify-between">
            <Link href="/" className="inline-flex items-center gap-1 text-paper/60 hover:text-paper">
              View store <ArrowUpRight className="size-3.5" aria-hidden />
            </Link>
            <form action={logoutAction}>
              <button type="submit" className="text-paper/60 hover:text-paper">
                Sign out
              </button>
            </form>
          </div>
        </div>
      </aside>
      <main id="main" className="min-w-0 px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
        <div className="mx-auto max-w-[90rem]">{children}</div>
      </main>
    </div>
  );
}
