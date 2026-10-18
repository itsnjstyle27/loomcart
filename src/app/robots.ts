import type { MetadataRoute } from "next";
import { siteConfig } from "@/shared/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/api/", "/account", "/checkout", "/cart", "/admin", "/login", "/register", "/search", "/dev/"] }],
    sitemap: `${siteConfig.url}/sitemap.xml`,
    host: siteConfig.url,
  };
}
