import { describe, expect, it } from "vitest";
import { challanLink, toE164, violatorEmail, violatorSms, type ChallanContext } from "@/lib/notifications/templates";

const ctx: ChallanContext = {
  challanNumber: "UP-LKO-2026-000042",
  amount: 1000,
  dueDate: new Date("2026-03-15T00:00:00Z"),
  plateNumber: "UP32AB1234",
  ownerName: "Aditya Mishra",
  violationType: "NO_HELMET",
  locationName: "Hazratganj",
  detectedAt: new Date("2026-02-14T03:12:00Z"),
  appUrl: "https://sentinel.example.com/",
  accessToken: "tok123",
};

describe("notification templates", () => {
  it("builds a signed public challan link", () => {
    expect(challanLink(ctx)).toBe("https://sentinel.example.com/challan/UP-LKO-2026-000042?t=tok123");
  });

  it("keeps the violator SMS within two segments and includes the essentials", () => {
    const sms = violatorSms(ctx);
    expect(sms.length).toBeLessThanOrEqual(306);
    expect(sms).toContain("UP 32 AB 1234");
    expect(sms).toContain("Rs 1,000");
    expect(sms).toContain("Riding without helmet");
    expect(sms).toContain("?t=tok123");
  });

  it("addresses the owner in the email", () => {
    const mail = violatorEmail(ctx);
    expect(mail.subject).toContain("UP-LKO-2026-000042");
    expect(mail.text).toContain("Dear Aditya Mishra");
    expect(mail.text).toContain("Sec 194D");
  });
});

describe("toE164", () => {
  it.each([
    ["+91 79751 00340", "+917975100340"],
    ["9876543210", "+919876543210"],
    ["919876543210", "+919876543210"],
    ["+1 (415) 555-0100", "+14155550100"],
  ])("%s -> %s", (input, expected) => expect(toE164(input)).toBe(expected));
});
