import { expect, test } from "@playwright/test";
import { sql } from "./helpers";

test("citizen looks up challans with plate + phone and pays one", async ({ page }) => {
  const [c] = await sql<{ plate_number: string; owner_phone: string; challan_number: string }[]>`
    select v.plate_number, v.owner_phone, c.challan_number
    from challans c join vehicles v on v.id = c.vehicle_id
    where c.status = 'UNPAID' order by c.issued_at desc limit 1`;
  test.skip(!c, "no unpaid challan in seed data");

  await page.goto("/challan");
  await page.getByLabel("Vehicle registration number").fill(c.plate_number);
  await page.getByLabel("Last 4 digits of registered mobile").fill(c.owner_phone.replace(/\D/g, "").slice(-4));
  await page.getByRole("button", { name: "Find challans" }).click();

  await page.getByRole("link", { name: new RegExp(c.challan_number) }).click();
  await expect(page.getByText(c.challan_number).first()).toBeVisible();
  await page.getByRole("button", { name: /^Pay ₹/ }).click();
  await expect(page.getByText(/Payment successful/)).toBeVisible();

  const [row] = await sql`select status, payment_reference from challans where challan_number = ${c.challan_number}`;
  expect(row.status).toBe("PAID");
  expect(row.payment_reference).toMatch(/^UPI-/);
});

test("wrong phone digits reveal nothing", async ({ page }) => {
  const [v] = await sql<{ plate_number: string; owner_phone: string }[]>`select plate_number, owner_phone from vehicles limit 1`;
  const wrong = v.owner_phone.replace(/\D/g, "").slice(-4) === "0000" ? "1111" : "0000";
  await page.goto("/challan");
  await page.getByLabel("Vehicle registration number").fill(v.plate_number);
  await page.getByLabel("Last 4 digits of registered mobile").fill(wrong);
  await page.getByRole("button", { name: "Find challans" }).click();
  await expect(page.getByText(/No records match/)).toBeVisible();
});

test("public challan pages require a valid signed link", async ({ page }) => {
  const [c] = await sql<{ challan_number: string }[]>`select challan_number from challans limit 1`;
  const res = await page.goto(`/challan/${c.challan_number}?t=forged-token-123`);
  expect(res?.status()).toBe(404);
});
