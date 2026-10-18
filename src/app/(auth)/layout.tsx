import Link from "next/link";
import { SmartImage } from "@/components/ui/smart-image";
import { unsplashUrl } from "@/shared/images";

/** Split layout for authentication: editorial image left, focused form right. */
export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <div className="relative hidden lg:block">
        <SmartImage src={unsplashUrl("photo-1668952135120-7d997b1b3778")} alt="" fill priority sizes="50vw" className="object-cover" />
        <div className="absolute inset-0 bg-gradient-to-t from-ink/55 via-transparent to-transparent" />
        <Link href="/" className="display absolute top-8 left-10 text-3xl text-paper">
          LoomCart
        </Link>
        <p className="display absolute right-10 bottom-10 left-10 text-5xl leading-tight text-paper">
          A wardrobe that <em>learns</em> what you love.
        </p>
      </div>
      <main id="main" className="flex flex-col px-6 py-8 sm:px-12">
        <Link href="/" className="display text-3xl lg:hidden">
          LoomCart
        </Link>
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-12">{children}</div>
      </main>
    </div>
  );
}
