export const siteConfig = {
  name: "LoomCart",
  tagline: "Considered clothing, chosen for you",
  description:
    "LoomCart is a modern fashion store for heavyweight essentials, quiet tailoring and streetwear, with a storefront that learns what you like.",
  url: process.env.APP_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
  support: "care@loomcart.test",
  freeShippingThreshold: 2_999_00,
  returnsDays: 30,
} as const;
