import { describe, expect, it } from "vitest";
import { formatCompactINR, maskName, maskPhone, percentChange, timeAgo, withParams } from "@/lib/utils";

describe("utils", () => {
  it("formats rupees compactly in lakh / crore", () => {
    expect(formatCompactINR(950)).toBe("₹950");
    expect(formatCompactINR(250_000)).toBe("₹2.50 L");
    expect(formatCompactINR(31_000_000)).toBe("₹3.10 Cr");
  });

  it("masks personal data for public pages", () => {
    expect(maskName("Aditya Mishra")).toBe("A***** M*****");
    expect(maskPhone("+91 79751 00340")).toBe("•••••• 0340");
  });

  it("computes percentage change safely", () => {
    expect(percentChange(150, 100)).toBe(50);
    expect(percentChange(0, 0)).toBe(0);
    expect(percentChange(5, 0)).toBeNull();
  });

  it("describes relative time", () => {
    const now = Date.parse("2026-01-01T12:00:00Z");
    expect(timeAgo(new Date(now - 10_000), now)).toBe("just now");
    expect(timeAgo(new Date(now - 5 * 60_000), now)).toBe("5 min ago");
    expect(timeAgo(new Date(now - 3 * 3_600_000), now)).toBe("3 hr ago");
    expect(timeAgo(new Date(now - 86_400_000), now)).toBe("1 day ago");
  });

  it("merges query params", () => {
    expect(withParams({ status: "PAID", page: "3" }, { page: undefined })).toBe("?status=PAID");
    expect(withParams({}, { q: "UP32" })).toBe("?q=UP32");
    expect(withParams({ a: "1" }, { a: "" })).toBe("");
  });
});
