import { describe, expect, it } from "vitest";
import { addDays, decideInitialStatus, isOverdue } from "@/lib/violations/decision";

const base = { confidence: 0.95, threshold: 0.9, vehicleRegistered: true, cameraActive: true, hasEvidence: true };

describe("decideInitialStatus", () => {
  it("auto-confirms high-confidence detections on registered vehicles", () => {
    expect(decideInitialStatus(base)).toMatchObject({ status: "CONFIRMED", autoConfirmed: true });
  });

  it("confirms exactly at the threshold", () => {
    expect(decideInitialStatus({ ...base, confidence: 0.9 }).status).toBe("CONFIRMED");
  });

  it("queues low-confidence detections for review", () => {
    const d = decideInitialStatus({ ...base, confidence: 0.72 });
    expect(d).toMatchObject({ status: "PENDING_REVIEW", autoConfirmed: false });
    expect(d.reason).toContain("72%");
  });

  it("queues unregistered plates even with high confidence", () => {
    expect(decideInitialStatus({ ...base, vehicleRegistered: false })).toMatchObject({
      status: "PENDING_REVIEW",
      reason: expect.stringContaining("registry"),
    });
  });

  it("never auto-issues a challan without an evidence image", () => {
    expect(decideInitialStatus({ ...base, hasEvidence: false })).toMatchObject({ status: "PENDING_REVIEW", reason: "No evidence image attached" });
  });

  it("queues everything from cameras that are not active", () => {
    expect(decideInitialStatus({ ...base, cameraActive: false }).status).toBe("PENDING_REVIEW");
  });
});

describe("date helpers", () => {
  it("adds calendar days in UTC", () => {
    expect(addDays(new Date("2026-01-30T10:00:00Z"), 30).toISOString()).toBe("2026-03-01T10:00:00.000Z");
  });

  it("flags only unpaid challans past their due date", () => {
    const now = new Date("2026-05-10T00:00:00Z");
    const past = new Date("2026-05-01T00:00:00Z");
    const future = new Date("2026-06-01T00:00:00Z");
    expect(isOverdue({ status: "UNPAID", dueDate: past }, now)).toBe(true);
    expect(isOverdue({ status: "UNPAID", dueDate: future }, now)).toBe(false);
    expect(isOverdue({ status: "PAID", dueDate: past }, now)).toBe(false);
  });
});
