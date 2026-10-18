import Link from "next/link";
import { getCollections, getNavigation } from "@/server/catalog/catalog.queries";
import { MainNav } from "@/components/layout/main-nav";
import { MobileNav } from "@/components/layout/mobile-nav";
import { HeaderActions } from "@/components/layout/header-actions";
import { SearchDialog } from "@/components/layout/search-dialog";
import { AnnouncementBar } from "@/components/layout/announcement-bar";

/**
 * Site header. Navigation data comes from the cached taxonomy, so the whole header is part
 * of the static shell; only the counts in <HeaderActions> depend on the visitor, and they
 * read the client shop store (hydrated by a streamed island), not cookies.
 */
export async function SiteHeader() {
  const [navigation, collections] = await Promise.all([getNavigation(), getCollections(true)]);
  return (
    <>
      <AnnouncementBar />
      <header className="sticky top-0 z-40 border-b border-line bg-paper/92 backdrop-blur-md supports-[backdrop-filter]:bg-paper/80">
        <div className="container-page grid h-16 grid-cols-[1fr_auto_1fr] items-center gap-4 lg:h-[4.5rem]">
          <div className="flex items-center gap-1">
            <MobileNav navigation={navigation} collections={collections} />
            <MainNav navigation={navigation} collections={collections} />
          </div>
          <Link href="/" aria-label="LoomCart home" className="display text-[1.65rem] leading-none tracking-[-0.02em] lg:text-[1.9rem]">
            LoomCart
          </Link>
          <div className="flex items-center justify-end gap-0.5">
            <SearchDialog />
            <HeaderActions />
          </div>
        </div>
      </header>
    </>
  );
}
