import { randomUUID } from "node:crypto";
import { prisma } from "@/server/db/client";
import { hashPassword } from "@/server/auth/password";
import { buildSearchDocument } from "@/server/catalog/catalog.mappers";

/** Empty every application table (keeps the migration history). */
export async function resetDatabase() {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length === 0) return;
  await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((table) => `"${table.tablename}"`).join(", ")} RESTART IDENTITY CASCADE`);
}

export const TEST_PASSWORD = "integration-password-1";
let cachedHash: Promise<string> | undefined;

export async function createUser(overrides: { email?: string; name?: string; role?: "CUSTOMER" | "ADMIN"; status?: "ACTIVE" | "SUSPENDED" } = {}) {
  cachedHash ??= hashPassword(TEST_PASSWORD);
  const user = await prisma.user.create({
    data: {
      email: overrides.email ?? `shopper-${randomUUID().slice(0, 8)}@loomcart.test`,
      name: overrides.name ?? "Test Shopper",
      role: overrides.role ?? "CUSTOMER",
      status: overrides.status ?? "ACTIVE",
      passwordHash: await cachedHash,
      emailVerifiedAt: new Date(),
    },
  });
  const address = await prisma.address.create({
    data: { userId: user.id, fullName: user.name, phone: "9876543210", line1: "42, 3rd Cross", city: "Bengaluru", state: "Karnataka", postalCode: "560038", isDefault: true },
  });
  return { ...user, addressId: address.id };
}

type ProductSpec = { slug: string; name?: string; priceMinor?: number; style?: string; category?: "t-shirts" | "cargo-pants" | "sneakers" | "dresses"; gender?: "MEN" | "WOMEN" | "UNISEX"; sizes?: string[]; stock?: number; popularity?: number };

/**
 * A small, fully-specified catalogue: one brand, a department with four categories, the
 * standard shipping method and a WELCOME10-style coupon. Products get one colour and the
 * given sizes, each with `stock` units on hand.
 */
export async function createCatalog(specs: ProductSpec[]) {
  const brand = await prisma.brand.create({ data: { slug: "test-brand", name: "Test Brand" } });
  const clothing = await prisma.category.create({ data: { slug: "clothing", name: "Clothing" } });
  const categories = Object.fromEntries(
    await Promise.all(
      (["t-shirts", "cargo-pants", "sneakers", "dresses"] as const).map(async (slug) => [slug, await prisma.category.create({ data: { slug, name: slug.replace("-", " "), parentId: clothing.id } })] as const),
    ),
  );
  await prisma.shippingMethod.create({ data: { code: "STANDARD", name: "Standard delivery", description: "3–6 days", priceMinor: 99_00, freeOverMinor: 2_999_00, minDays: 3, maxDays: 6, sortOrder: 1 } });
  await prisma.coupon.create({ data: { code: "WELCOME10", description: "10% off", type: "PERCENTAGE", value: 10, maxDiscountMinor: 1_000_00, minSubtotalMinor: 0, perUserLimit: 1 } });

  const products = [];
  for (const spec of specs) {
    const category = categories[spec.category ?? "t-shirts"]!;
    const style = spec.style ?? "streetwear";
    const product = await prisma.product.create({
      data: {
        slug: spec.slug,
        name: spec.name ?? spec.slug,
        description: "A test product used by integration tests.",
        brandId: brand.id,
        categoryId: category.id,
        gender: spec.gender ?? "UNISEX",
        status: "ACTIVE",
        priceMinor: spec.priceMinor ?? 1_790_00,
        material: "Cotton",
        style,
        careInstructions: "Wash cold",
        popularityScore: spec.popularity ?? 1,
        publishedAt: new Date(Date.now() - 60 * 86_400_000),
        searchDocument: buildSearchDocument({ brand: brand.name, category: category.name, department: "Clothing", colors: ["Black"], style, material: "Cotton", tags: [], gender: spec.gender ?? "UNISEX" }),
        images: { create: { url: "photo-test", alt: spec.slug } },
      },
    });
    const variants = [];
    for (const [index, size] of (spec.sizes ?? ["M"]).entries()) {
      variants.push(
        await prisma.productVariant.create({
          data: { productId: product.id, sku: `${spec.slug}-${size}`.toUpperCase(), colorName: "Black", colorHex: "#111111", colorFamily: "black", size, sizeSort: index, stockQuantity: spec.stock ?? 10 },
        }),
      );
    }
    products.push({ ...product, variants });
  }
  return { brand, categories, products };
}

export const subjectFor = (userId: string | null, sessionId = `test-session-${randomUUID().slice(0, 8)}`) => ({ userId, sessionId });

/** A checkout idempotency key in the format the API accepts. */
export const checkoutKey = () => randomUUID().replaceAll("-", "");
