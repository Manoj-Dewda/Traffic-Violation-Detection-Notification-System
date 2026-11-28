import { expect, test } from "@playwright/test";

test("health endpoint reports database status", async ({ request }) => {
  const res = await request.get("/api/v1/health");
  expect(res.ok()).toBeTruthy();
  expect(await res.json()).toMatchObject({ status: "ok", database: { ok: true } });
});

test("ingest rejects requests without a valid camera key", async ({ request }) => {
  const res = await request.post("/api/v1/ingest/violations", {
    headers: { Authorization: "Bearer tvds_live_invalid" },
    multipart: { plate_number: "UP32AB1234" },
  });
  expect(res.status()).toBe(401);
});

test("CSV export requires a session", async ({ request }) => {
  const res = await request.get("/api/v1/violations/export");
  expect(res.status()).toBe(401);
});

test("cron endpoint requires the cron secret", async ({ request }) => {
  const res = await request.get("/api/cron/challan-reminders");
  expect(res.status()).toBe(401);
});
