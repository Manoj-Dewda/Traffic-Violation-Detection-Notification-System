import type { Page } from "@playwright/test";
import { config } from "dotenv";
import postgres from "postgres";

config({ path: [".env.local", ".env"], quiet: true });

export const sql = postgres(process.env.DATABASE_URL!, { max: 1, idle_timeout: 2, onnotice: () => {} });

export async function loginAs(page: Page, role: "admin" | "officer") {
  const creds = role === "admin" ? ["admin@tvds.dev", "Admin@123"] : ["officer@tvds.dev", "Officer@123"];
  await page.goto("/login");
  await page.getByLabel("Work email").fill(creds[0]);
  await page.getByLabel("Password").fill(creds[1]);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/dashboard");
}
