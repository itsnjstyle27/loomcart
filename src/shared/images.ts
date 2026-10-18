/**
 * Image URLs. Catalog photography is served by Unsplash's imgix CDN, which resizes and
 * re-encodes at the edge, so we ask it for exactly the width next/image wants instead of
 * double-processing through /_next/image. Uploaded media (local or object storage) uses
 * the built-in optimizer.
 */
const UNSPLASH_HOST = "https://images.unsplash.com/";

/** Stored image reference → URL. Absolute URLs and site paths (`/uploads/…`) pass through; bare ids are Unsplash photos. */
export function unsplashUrl(pathOrUrl: string): string {
  return pathOrUrl.startsWith("http") || pathOrUrl.startsWith("/") ? pathOrUrl : `${UNSPLASH_HOST}${pathOrUrl}`;
}

export function isUnsplash(src: string): boolean {
  return src.startsWith(UNSPLASH_HOST);
}

/** next/image loader for Unsplash sources. `crop=entropy` keeps the garment in frame. */
export function unsplashLoader({ src, width, quality }: { src: string; width: number; quality?: number }): string {
  const url = new URL(src);
  url.searchParams.set("auto", "format");
  url.searchParams.set("fit", "crop");
  url.searchParams.set("crop", "entropy");
  url.searchParams.set("w", String(width));
  url.searchParams.set("q", String(quality ?? 75));
  return url.toString();
}

/** Fixed-size URL for non-next/image contexts (emails, Open Graph, JSON-LD). */
export function sizedImageUrl(src: string, width: number, height?: number): string {
  if (!isUnsplash(src)) return src;
  const url = new URL(src);
  url.searchParams.set("auto", "format");
  url.searchParams.set("fit", "crop");
  url.searchParams.set("w", String(width));
  if (height) url.searchParams.set("h", String(height));
  url.searchParams.set("q", "80");
  return url.toString();
}
