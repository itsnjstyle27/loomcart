import { AccountNav } from "@/components/account/account-nav";

/**
 * Account shell. The navigation is static; each page streams its own user-specific content
 * behind Suspense and re-verifies the session itself (the proxy redirect is only a UX hint).
 */
export default function AccountLayout({ children }: LayoutProps<"/account">) {
  return (
    <div className="container-page pt-10 lg:pt-14">
      <p className="eyebrow">Your account</p>
      <div className="mt-6 grid gap-10 lg:grid-cols-[14rem_1fr] lg:gap-16">
        <AccountNav />
        <div className="min-w-0">{children}</div>
      </div>
    </div>
  );
}
