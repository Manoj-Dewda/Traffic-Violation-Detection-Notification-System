import { expect, test } from "@playwright/test";
import { loginAs, sql } from "./helpers";

test("officer confirms a queued detection and a challan is issued", async ({ page }) => {
  const [v] = await sql<{ id: string; reference: string }[]>`
    select id, reference from violations
    where status = 'PENDING_REVIEW' and vehicle_id is not null
    order by detected_at desc limit 1`;
  test.skip(!v, "no reviewable detection in seed data");

  await loginAs(page, "officer");
  await page.goto(`/dashboard/violations/${v.id}`);
  await expect(page.getByRole("heading", { name: v.reference })).toBeVisible();
  await page.getByRole("button", { name: /Confirm violation & issue e-challan/ }).click();
  await expect(page.getByRole("status")).toContainText(/e-Challan UP-LKO-\d{4}-\d{6} issued/);

  const [row] = await sql`select v.status, c.challan_number from violations v join challans c on c.violation_id = v.id where v.id = ${v.id}`;
  expect(row.status).toBe("CONFIRMED");
  expect(row.challan_number).toMatch(/^UP-LKO-/);
});

test("rejecting requires a reason and records it", async ({ page }) => {
  const [v] = await sql<{ id: string }[]>`select id from violations where status = 'PENDING_REVIEW' order by detected_at limit 1`;
  test.skip(!v, "no pending detection in seed data");

  await loginAs(page, "officer");
  await page.goto(`/dashboard/violations/${v.id}`);
  await page.getByRole("tab", { name: "Reject" }).click();
  await page.getByRole("button", { name: "False positive" }).click();
  await page.getByRole("button", { name: "Reject detection" }).click();
  await expect(page.getByRole("status")).toContainText("rejected");

  const [row] = await sql`select status, review_note from violations where id = ${v.id}`;
  expect(row).toMatchObject({ status: "REJECTED", review_note: "False positive" });
});

test("violations list filters by status through the URL", async ({ page }) => {
  await loginAs(page, "officer");
  await page.goto("/dashboard/violations?status=REJECTED");
  const rows = page.locator("tbody tr");
  await expect(rows.first()).toBeVisible();
  await expect(rows.filter({ hasText: "Pending review" })).toHaveCount(0);
});

test("dashboard simulator pushes a detection through the pipeline", async ({ page }) => {
  await loginAs(page, "admin");
  await page.goto("/dashboard/cameras");
  await page.getByRole("button", { name: "Simulate detection" }).first().click();
  await expect(page.getByRole("status").first()).toContainText(/VIO-\d{4}-\d{6}|Duplicate/);
});
