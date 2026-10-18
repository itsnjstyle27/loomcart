import { expect, test } from "@playwright/test";

test.describe("accounts", () => {
  test("register, sign out and sign back in", async ({ page }) => {
    const email = `e2e-${Date.now()}@loomcart.test`;
    const password = "e2e-password-for-tests";

    await page.goto("/register");
    await page.getByLabel("Full name").fill("E2E Shopper");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Create account" }).click();
    await page.waitForURL(/\/account/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/E2E|Welcome|account/i);

    await page.getByTestId("sign-out").click();
    await page.waitForURL((url) => !url.pathname.startsWith("/account"));

    await page.goto("/login");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(/\/account/);
  });

  test("protected pages send guests to sign in and back", async ({ page }) => {
    await page.goto("/account/orders");
    await expect(page).toHaveURL(/\/login\?next=%2Faccount%2Forders|\/login\?next=\/account\/orders/);
  });

  test("a wrong password is refused without revealing which part was wrong", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill("demo@loomcart.test");
    await page.getByLabel("Password", { exact: true }).fill("definitely-not-it");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "That email and password combination is not right." })).toBeVisible();
  });
});
