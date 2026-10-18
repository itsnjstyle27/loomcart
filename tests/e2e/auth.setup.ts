import { test as setup } from "@playwright/test";
import { ADMIN_EMAIL, ADMIN_STATE, CUSTOMER_STATE, DEMO_EMAIL, seedPassword, signIn } from "./helpers";

setup("sign in as the demo customer", async ({ page }) => {
  await signIn(page, DEMO_EMAIL, seedPassword("customer"));
  await page.context().storageState({ path: CUSTOMER_STATE });
});

setup("sign in as the store admin", async ({ page }) => {
  await signIn(page, ADMIN_EMAIL, seedPassword("admin"), "/admin");
  await page.context().storageState({ path: ADMIN_STATE });
});
