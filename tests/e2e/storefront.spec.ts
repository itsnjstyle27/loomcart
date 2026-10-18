import { expect, test } from "@playwright/test";
import { addFirstAvailableSize, openInStockProduct } from "./helpers";

test.describe("storefront (guest)", () => {
  test("home page renders the editorial shell and product rails", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("link", { name: "LoomCart home" })).toBeVisible();
    await expect(page.getByTestId("product-card").first()).toBeVisible();
    expect(await page.getByTestId("product-card").count()).toBeGreaterThan(4);
  });

  test("filters and sorting live in the URL", async ({ page }) => {
    await page.goto("/products?category=clothing&color=black&size=M");
    await expect(page.getByTestId("result-count")).toHaveText(/\d+ pieces?/);
    const filtered = await page.getByTestId("product-card").count();
    expect(filtered).toBeGreaterThan(0);

    await page.getByLabel("Sort products").selectOption("price-asc");
    await expect(page).toHaveURL(/sort=price-asc/);
    await expect(page).toHaveURL(/color=black/);
    const prices = await page.getByTestId("product-card").evaluateAll((cards) =>
      cards.map((card) => Number((card.querySelector(".tabular-nums span")?.textContent ?? "").replace(/[^\d]/g, ""))),
    );
    expect(prices.length).toBeGreaterThan(1);
    expect([...prices].sort((a, b) => a - b)).toEqual(prices);
  });

  test("search finds products by name and attributes", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: /Search/ }).first().click();
    await page.getByLabel("Search products").fill("hoodie");
    await page.getByLabel("Search products").press("Enter");
    await expect(page).toHaveURL(/\/search\?q=hoodie/);
    await expect(page.getByTestId("product-card").first()).toBeVisible();
    await expect(page.getByTestId("product-grid")).toContainText(/hoodie/i);
  });

  test("product page: choose a size and add to the bag", async ({ page }) => {
    const name = await openInStockProduct(page);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
    await addFirstAvailableSize(page);
    await expect(page.getByTestId("cart-drawer").getByTestId("cart-line").first()).toContainText(name);
  });

  test("recently viewed follows the guest from page to page", async ({ page }) => {
    const first = await openInStockProduct(page, "/products?category=clothing");
    const second = await openInStockProduct(page, "/products?category=footwear");
    await page.goto("/");
    const section = page.getByTestId("recently-viewed");
    await expect(section).toBeVisible();
    await expect(section).toContainText(second);
    await expect(section).toContainText(first);
  });

  test("guests can save to a wishlist on this device", async ({ page }) => {
    const name = await openInStockProduct(page);
    const save = page.getByTestId("wishlist-save");
    await expect(save).toBeEnabled();
    await save.click();
    await expect(save).toHaveAttribute("aria-pressed", "true");
    await page.goto("/wishlist");
    await expect(page.getByTestId("wishlist-item").filter({ hasText: name })).toBeVisible();
  });
});
