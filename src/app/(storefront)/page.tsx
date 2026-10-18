import type { Route } from "next";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowRight, RotateCcw, ShieldCheck, Truck } from "lucide-react";
import { getCollections, getNavigation, getRail } from "@/server/catalog/catalog.queries";
import { getVisitorContext } from "@/server/personalization/visitor-context";
import { RecommendationSection, RailSkeleton } from "@/components/recommendations/recommendation-section";
import { RecentlyViewedSection } from "@/components/recommendations/recently-viewed-section";
import { ProductRail } from "@/components/product/product-rail";
import { ProductCard } from "@/components/product/product-card";
import { SectionHeading } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { SmartImage } from "@/components/ui/smart-image";
import { NewsletterForm } from "@/components/layout/newsletter-form";
import { JsonLd, organizationJsonLd } from "@/components/seo/json-ld";
import { unsplashUrl } from "@/shared/images";
import { formatMoney } from "@/shared/money";
import { siteConfig } from "@/shared/site";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

/**
 * Home. Static and cached sections form the prerendered shell; the two personal slots stream
 * in per visitor. Returning shoppers get "You might like" and "Recently viewed" right under
 * the hero; first-time visitors get a popularity rail further down instead, so the page never
 * feels algorithmically cluttered.
 */
export default function HomePage() {
  return (
    <>
      <JsonLd data={organizationJsonLd()} />
      <Hero />
      <Suspense fallback={null}>
        <PersonalTop />
      </Suspense>
      <NewArrivals />
      <FeaturedCollections />
      <Suspense fallback={<RailSkeleton title="Popular right now" />}>
        <PersonalBottom />
      </Suspense>
      <Categories />
      <PromoBand />
      <BestSellers />
      <Values />
      <NewsletterBand />
    </>
  );
}

function Hero() {
  return (
    <section className="relative overflow-hidden border-b border-line">
      <div className="container-page grid min-h-[min(88vh,52rem)] items-stretch gap-0 lg:grid-cols-12">
        <div className="flex flex-col justify-center py-14 lg:col-span-5 lg:py-20 lg:pr-12">
          <p className="eyebrow animate-fade-up">The Autumn Edit · 2026</p>
          <h1 className="display mt-6 text-[clamp(3.4rem,8vw,7.25rem)] animate-fade-up [animation-delay:80ms]">
            Dressed for the life you <em className="text-ink-soft">actually</em> live.
          </h1>
          <p className="mt-7 max-w-md text-[0.95rem] leading-relaxed text-ink-soft animate-fade-up [animation-delay:160ms]">
            Heavyweight essentials, quiet tailoring and streetwear staples, with a storefront that learns your taste the more you browse.
          </p>
          <div className="mt-10 flex flex-wrap gap-3 animate-fade-up [animation-delay:240ms]">
            <Button asChild size="lg">
              <Link href={"/products?sort=newest" as Route}>Shop new in</Link>
            </Button>
            <Button asChild size="lg" variant="secondary">
              <Link href={"/collections/quiet-tailoring" as Route}>Explore the edit</Link>
            </Button>
          </div>
        </div>
        <div className="relative -mx-4 min-h-[28rem] sm:-mx-6 lg:col-span-7 lg:mx-0 lg:-mr-10">
          <SmartImage
            src={unsplashUrl("photo-1779406167603-d0afe0a4cdd7")}
            alt="Model in a soft beige suit seated against a warm studio backdrop"
            fill
            priority
            sizes="(min-width: 1024px) 60vw, 100vw"
            className="object-cover object-[50%_30%]"
          />
          <Link
            href={"/products/wool-blend-overcoat" as Route}
            className="group absolute bottom-6 left-6 flex items-center gap-4 bg-canvas/95 py-3 pr-5 pl-3 backdrop-blur transition-colors hover:bg-canvas sm:bottom-10 sm:left-10"
          >
            <span className="relative size-14 overflow-hidden bg-sand">
              <SmartImage src={unsplashUrl("photo-1619603364937-8d7af41ef206")} alt="" fill sizes="56px" className="object-cover" />
            </span>
            <span>
              <span className="eyebrow block">Halden Studio</span>
              <span className="block text-sm">Wool-Blend Overcoat</span>
              <span className="text-xs text-muted">{formatMoney(9_990_00)}</span>
            </span>
            <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" strokeWidth={1.5} />
          </Link>
        </div>
      </div>
    </section>
  );
}

async function PersonalTop() {
  const context = await getVisitorContext();
  if (!context.isReturning) return null;
  return (
    <>
      <RecommendationSection surface="HOME" title="You might like" limit={10} />
      <RecentlyViewedSection />
    </>
  );
}

async function PersonalBottom() {
  const context = await getVisitorContext();
  if (context.isReturning) return null;
  return <RecommendationSection surface="HOME" title="You might like" fallbackTitle="Popular right now" eyebrow="Trending this week" limit={8} />;
}

async function NewArrivals() {
  const products = await getRail("new", 10);
  return (
    <section className="container-page py-16 lg:py-24" aria-labelledby="new-arrivals">
      <SectionHeading eyebrow="Just landed" title={<span id="new-arrivals">New arrivals</span>} action={{ href: "/products?sort=newest", label: "Shop all new" }} />
      <ProductRail label="New arrivals">
        {products.map((product, index) => (
          <ProductCard key={product.id} product={product} priority={index < 2} />
        ))}
      </ProductRail>
    </section>
  );
}

async function FeaturedCollections() {
  const collections = await getCollections(true);
  const [first, ...rest] = collections;
  if (!first) return null;
  return (
    <section className="container-page py-16 lg:py-24" aria-labelledby="collections-heading">
      <SectionHeading eyebrow="Edits" title={<span id="collections-heading">Shop by collection</span>} />
      <div className="grid gap-4 lg:grid-cols-12 lg:gap-6">
        <CollectionTile collection={first} className="lg:col-span-7 lg:row-span-2" tall />
        {rest.map((collection) => (
          <CollectionTile key={collection.slug} collection={collection} className="lg:col-span-5" />
        ))}
      </div>
    </section>
  );
}

function CollectionTile({
  collection,
  className,
  tall,
}: {
  collection: Awaited<ReturnType<typeof getCollections>>[number];
  className?: string;
  tall?: boolean;
}) {
  return (
    <Link href={`/collections/${collection.slug}` as Route} className={`group relative block overflow-hidden bg-sand ${className ?? ""}`}>
      <div className={tall ? "relative aspect-[4/5] lg:aspect-auto lg:h-full lg:min-h-[44rem]" : "relative aspect-[16/11]"}>
        {collection.imageUrl ? (
          <SmartImage src={collection.imageUrl} alt="" fill sizes={tall ? "(min-width: 1024px) 58vw, 100vw" : "(min-width: 1024px) 40vw, 100vw"} className="object-cover transition-transform duration-[1.4s] ease-out group-hover:scale-[1.03]" />
        ) : null}
        <div className="absolute inset-0 bg-gradient-to-t from-ink/65 via-ink/10 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 p-6 text-paper sm:p-8">
          <p className="text-[0.6875rem] tracking-[0.16em] text-paper/80 uppercase">{collection.eyebrow}</p>
          <h3 className={tall ? "display mt-2 text-5xl sm:text-6xl" : "display mt-2 text-4xl"}>{collection.title}</h3>
          <p className="mt-3 max-w-sm text-sm text-paper/85">{collection.description}</p>
          <span className="mt-5 inline-flex items-center gap-2 text-xs font-medium tracking-[0.14em] uppercase">
            Shop {collection.productCount} pieces <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" strokeWidth={1.5} />
          </span>
        </div>
      </div>
    </Link>
  );
}

async function Categories() {
  const navigation = await getNavigation();
  const tiles = navigation.flatMap((department) => department.children).filter((category) => ["t-shirts", "cargo-pants", "jackets-coats", "dresses", "sneakers", "bags"].includes(category.slug));
  return (
    <section className="container-page py-16 lg:py-24" aria-labelledby="categories-heading">
      <SectionHeading eyebrow="Find your way in" title={<span id="categories-heading">Shop by category</span>} action={{ href: "/products", label: "View everything" }} />
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6 lg:gap-5">
        {tiles.map((category) => (
          <Link key={category.slug} href={`/products?category=${category.slug}` as Route} className="group block">
            <div className="relative aspect-[3/4] overflow-hidden bg-sand">
              {category.imageUrl ? <SmartImage src={category.imageUrl} alt="" fill sizes="(min-width: 1024px) 15vw, 45vw" className="object-cover transition-transform duration-700 ease-out group-hover:scale-[1.04]" /> : null}
            </div>
            <p className="mt-3 flex items-center justify-between text-sm">
              {category.name}
              <ArrowRight className="size-3.5 -translate-x-1 opacity-0 transition-all group-hover:translate-x-0 group-hover:opacity-100" strokeWidth={1.5} />
            </p>
          </Link>
        ))}
      </div>
    </section>
  );
}

function PromoBand() {
  return (
    <section className="relative my-10 overflow-hidden bg-ink text-paper">
      <div className="grid lg:grid-cols-2">
        <div className="relative min-h-[22rem] lg:min-h-[34rem]">
          <SmartImage src={unsplashUrl("photo-1783113298321-6fffb39a4f8b")} alt="Model in a white linen shirt by the sea" fill sizes="(min-width: 1024px) 50vw, 100vw" className="object-cover" />
        </div>
        <div className="flex flex-col justify-center px-6 py-16 sm:px-12 lg:px-20">
          <p className="text-[0.6875rem] tracking-[0.16em] text-paper/60 uppercase">Collection 03</p>
          <h2 className="display mt-4 text-5xl sm:text-6xl">
            Summer in <em>linen</em>
          </h2>
          <p className="mt-5 max-w-md text-sm leading-relaxed text-paper/75">
            European flax that breathes in the heat and softens with every wash. Camp collars, easy trousers and belted dresses for long, warm days.
          </p>
          <div className="mt-8">
            <Button asChild variant="secondary" size="lg" className="border-paper text-paper hover:bg-paper hover:text-ink">
              <Link href={"/collections/summer-linen" as Route}>Shop the collection</Link>
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}

async function BestSellers() {
  const products = await getRail("bestsellers", 8);
  return (
    <section className="container-page py-16 lg:py-24" aria-labelledby="best-sellers">
      <SectionHeading eyebrow="Loved by many" title={<span id="best-sellers">Best sellers</span>} action={{ href: "/products?sort=featured", label: "Shop best sellers" }} />
      <div className="grid grid-cols-2 gap-x-4 gap-y-10 md:grid-cols-3 lg:grid-cols-4 lg:gap-x-6">
        {products.map((product) => (
          <ProductCard key={product.id} product={product} />
        ))}
      </div>
    </section>
  );
}

function Values() {
  const values = [
    { icon: Truck, title: "Complimentary delivery", body: `On every order over ${formatMoney(siteConfig.freeShippingThreshold)}, tracked to your door.` },
    { icon: RotateCcw, title: `${siteConfig.returnsDays}-day returns`, body: "Changed your mind? Send it back, unworn, within a month." },
    { icon: ShieldCheck, title: "Secure payments", body: "Cards, UPI and netbanking through Razorpay. We never see your card details." },
  ];
  return (
    <section className="border-y border-line">
      <div className="container-page grid gap-10 py-14 md:grid-cols-3">
        {values.map(({ icon: Icon, title, body }) => (
          <div key={title} className="flex gap-4">
            <Icon className="mt-0.5 size-5 shrink-0" strokeWidth={1.25} />
            <div>
              <p className="text-sm font-medium">{title}</p>
              <p className="mt-1 text-sm leading-relaxed text-muted">{body}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function NewsletterBand() {
  return (
    <section className="container-page pt-20">
      <div className="grid items-end gap-10 bg-sand px-6 py-14 sm:px-12 lg:grid-cols-2 lg:px-16 lg:py-20">
        <div>
          <p className="eyebrow">The LoomCart letter</p>
          <h2 className="display mt-4 text-5xl sm:text-6xl">
            First look at <em>new arrivals.</em>
          </h2>
        </div>
        <div>
          <p className="mb-6 text-sm leading-relaxed text-ink-soft">Restocks, early access and the occasional edit, every other week. Unsubscribe whenever you like.</p>
          <NewsletterForm source="home" />
        </div>
      </div>
    </section>
  );
}
