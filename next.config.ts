import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

/**
 * Content Security Policy.
 *
 * Nonce-based CSP requires every page to render dynamically, which would throw away the
 * prerendered static shells Cache Components produces. We keep PPR and instead lock down
 * everything except inline scripts (needed for Next's streamed RSC payload): no plugins,
 * no foreign frames except Razorpay Checkout, no framing of this site, and forms may only
 * post back to this origin. React's escaping remains the primary XSS defence.
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' https://checkout.razorpay.com${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://images.unsplash.com https://*.razorpay.com",
  "font-src 'self' data:",
  "connect-src 'self' https://api.razorpay.com https://lumberjack.razorpay.com",
  "frame-src https://api.razorpay.com https://checkout.razorpay.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(isDev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), browsing-topics=()" },
  ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }]),
];

const nextConfig: NextConfig = {
  // Partial prerendering + `use cache`: static shells with streamed personalised holes.
  cacheComponents: true,
  // Links prefetch each route's static shell (App Shell) by default.
  partialPrefetching: true,
  cacheLife: {
    // Catalog data: served from cache, refreshed hourly, and invalidated immediately by tag
    // when an admin edits a product or inventory changes.
    catalog: { stale: 300, revalidate: 3600, expire: 86_400 },
    // Merchandising rails (trending, best sellers) shift slowly with behaviour.
    merchandising: { stale: 300, revalidate: 900, expire: 21_600 },
  },
  typedRoutes: true,
  output: "standalone",
  poweredByHeader: false,
  images: {
    remotePatterns: [{ protocol: "https", hostname: "images.unsplash.com" }],
    formats: ["image/avif", "image/webp"],
    qualities: [70, 85],
  },
  serverExternalPackages: ["embedded-postgres"],
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Uploaded media is never a document: the later rule wins for the same header key.
      { source: "/uploads/:path*", headers: [{ key: "Content-Security-Policy", value: "default-src 'none'; sandbox" }] },
    ];
  },
};

export default nextConfig;
