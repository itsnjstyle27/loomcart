import { expect, type Page } from "@playwright/test";

export const CUSTOMER_STATE = "tests/e2e/.auth/customer.json";
export const ADMIN_STATE = "tests/e2e/.auth/admin.json";

export const DEMO_EMAIL = "demo@loomcart.test";
export const ADMIN_EMAIL = "admin@loomcart.test";

/** Seed passwords come from the environment (see .env.example), never from the test source. */
export function seedPassword(role: "customer" | "admin"): string {
  const value = role === "customer" ? process.env.SEED_CUSTOMER_PASSWORD : process.env.SEED_ADMIN_PASSWORD;
  return value || (role === "customer" ? "loomcart-demo-customer" : "loomcart-demo-admin");
}

export async function signIn(page: Page, email: string, password: string, next = "/account") {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

/** Pick the first size that is in stock and add it to the bag from a product page. */
export async function addFirstAvailableSize(page: Page) {
  const sizes = page.getByRole("radiogroup", { name: "Size" }).getByRole("radio");
  const count = await sizes.count();
  for (let index = 0; index < count; index += 1) {
    const size = sizes.nth(index);
    if ((await size.getAttribute("aria-disabled")) !== "true") {
      await size.click();
      break;
    }
  }
  await page.getByTestId("add-to-bag").click();
  await expect(page.getByTestId("cart-drawer")).toBeVisible();
}

/** Open a product that is in stock from a listing (stock moves as tests place orders). */
export async function openInStockProduct(page: Page, listing = "/products?category=clothing&sort=newest") {
  await page.goto(listing);
  const card = page.getByTestId("product-card").filter({ hasNot: page.getByText("Sold out") }).first();
  const name = (await card.getByRole("heading").textContent())?.trim() ?? "";
  // The view beacon records history (cookie for guests); let it land before moving on.
  const viewed = page.waitForResponse((response) => response.url().includes("/api/events/view"));
  await card.getByRole("heading").getByRole("link").click();
  await page.waitForURL(/\/products\/[a-z0-9-]+$/);
  await viewed;
  return name;
}
