import { expect, test } from "@playwright/test";
import { ADMIN_STATE, CUSTOMER_STATE } from "./helpers";

test.describe("personalised recommendations", () => {
  test.use({ storageState: CUSTOMER_STATE });

  test("the demo shopper gets an explained 'You might like' rail", async ({ page }) => {
    await page.goto("/");
    const rail = page.getByTestId("recommendations-home");
    await expect(rail).toBeVisible();
    await expect(rail).toHaveAttribute("data-algorithm", /content-v1|popularity-v1/);
    await expect(rail.getByTestId("product-card").first()).toBeVisible();
    expect(await rail.getByTestId("product-card").count()).toBeGreaterThanOrEqual(4);
  });

  test("product pages show similar items, never the product itself", async ({ page }) => {
    await page.goto("/products/boxy-heavyweight-tee");
    const rail = page.getByTestId("recommendations-product");
    await expect(rail).toBeVisible();
    await expect(rail.locator('a[href="/products/boxy-heavyweight-tee"]')).toHaveCount(0);
  });
});

test.describe("admin authorization", () => {
  test.describe("as a customer", () => {
    test.use({ storageState: CUSTOMER_STATE });

    test("the back office is not discoverable", async ({ page }) => {
      await page.goto("/admin");
      await expect(page.getByText("Net revenue")).toHaveCount(0);
      await expect(page.getByRole("heading", { name: /Not quite/i })).toBeVisible();
    });

    test("admin APIs refuse the request", async ({ page }) => {
      await page.goto("/");
      const status = await page.evaluate(async () => {
        const body = new FormData();
        body.set("file", new File([new Uint8Array(10)], "x.png"));
        return (await fetch("/api/admin/uploads", { method: "POST", body })).status;
      });
      expect(status).toBe(403);
    });
  });

  test.describe("as the admin", () => {
    test.use({ storageState: ADMIN_STATE });

    test("sees the dashboard, orders and recommendation analytics", async ({ page }) => {
      await page.goto("/admin");
      await expect(page.getByText("Net revenue")).toBeVisible();
      await expect(page.getByRole("img", { name: /Revenue by day/ })).toBeVisible();

      await page.getByRole("link", { name: "Orders" }).first().click();
      await expect(page.getByRole("heading", { name: "Orders", level: 1 })).toBeVisible();
      await expect(page.getByRole("table", { name: "Orders" })).toBeVisible();

      await page.goto("/admin/recommendations");
      await expect(page.getByText("Algorithm comparison")).toBeVisible();
    });
  });
});
