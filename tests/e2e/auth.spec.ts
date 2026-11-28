import { expect, test } from "@playwright/test";
import { loginAs } from "./helpers";

test("protected pages redirect to login and back after sign-in", async ({ page }) => {
  await page.goto("/dashboard/challans");
  await expect(page).toHaveURL(/\/login\?next=%2Fdashboard%2Fchallans/);
  await page.getByLabel("Work email").fill("officer@tvds.dev");
  await page.getByLabel("Password").fill("Officer@123");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard\/challans$/);
  await expect(page.getByRole("heading", { name: "e-Challans" })).toBeVisible();
});

test("wrong password shows a generic error", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Work email").fill("officer@tvds.dev");
  await page.getByLabel("Password").fill("not-the-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Invalid email or password.")).toBeVisible();
});

test("officers cannot open admin settings", async ({ page }) => {
  await loginAs(page, "officer");
  await expect(page.getByRole("link", { name: "Users & audit" })).toHaveCount(0);
  await page.goto("/dashboard/settings");
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("sign out clears the session", async ({ page }) => {
  await loginAs(page, "officer");
  await page.getByRole("button", { name: "Sign out" }).first().click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login/);
});
