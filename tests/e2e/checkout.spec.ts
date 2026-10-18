import { expect, test, type Page } from "@playwright/test";
import { addFirstAvailableSize, CUSTOMER_STATE, openInStockProduct } from "./helpers";

test.use({ storageState: CUSTOMER_STATE });

async function startCheckout(page: Page) {
  await openInStockProduct(page);
  await addFirstAvailableSize(page);
  await page.goto("/checkout");
  await expect(page.getByTestId("address-option").first()).toBeVisible();
  await expect(page.getByTestId("place-order")).toBeEnabled();
  const total = (await page.getByTestId("checkout-total").textContent())?.trim();
  await page.getByTestId("place-order").click();
  await expect(page.getByTestId("mock-payment-sheet")).toBeVisible();
  return total;
}

async function expectConfirmed(page: Page, total: string | undefined) {
  await page.waitForURL(/\/checkout\/confirmation\/LC-/);
  await expect(page.getByTestId("order-confirmed")).toBeVisible();
  const orderNumber = page.url().split("/").pop()!;
  await page.goto("/account/orders");
  const order = page.getByTestId("order-list").getByRole("link").filter({ hasText: orderNumber });
  await expect(order).toBeVisible();
  if (total) await expect(order).toContainText(total);
}

test.describe("checkout (demo customer)", () => {
  test("pays by card and lands on a paid confirmation", async ({ page }) => {
    const total = await startCheckout(page);
    await page.getByRole("radio", { name: "Card" }).click();
    await page.getByTestId("mock-card-number").fill("4111 1111 1111 1111");
    await page.getByTestId("mock-pay").click();
    await expectConfirmed(page, total);
  });

  test("a declined UPI payment can be retried successfully", async ({ page }) => {
    const total = await startCheckout(page);
    await page.getByRole("radio", { name: "UPI" }).click();
    await page.getByTestId("mock-upi-id").fill("failure@upi");
    await page.getByTestId("mock-pay").click();
    await expect(page.getByText(/Payment declined: UPI request was declined/)).toBeVisible();

    // The order is still awaiting payment with its stock held; paying again reuses it.
    await page.getByTestId("place-order").click();
    await expect(page.getByTestId("mock-payment-sheet")).toBeVisible();
    await page.getByRole("radio", { name: "UPI" }).click();
    await page.getByTestId("mock-upi-id").fill("success@upi");
    await page.getByTestId("mock-pay").click();
    await expectConfirmed(page, total);
  });
});
