import { describe, expect, it } from "vitest";
import { ingestSchema, vehicleFormSchema } from "@/lib/validation";

const valid = {
  plate_number: "up 32 ab 1234",
  violation_type: "NO_HELMET",
  confidence: "0.87",
  detected_at: new Date(Date.now() - 60_000).toISOString(),
  vehicle_class: "motorcycle",
  metadata: '{"track_id": 4}',
};

describe("ingestSchema", () => {
  it("normalises a valid edge payload", () => {
    const r = ingestSchema.parse(valid);
    expect(r.plate_number).toBe("UP32AB1234");
    expect(r.confidence).toBe(0.87);
    expect(r.vehicle_class).toBe("MOTORCYCLE");
    expect(r.detected_at).toBeInstanceOf(Date);
    expect(r.metadata).toEqual({ track_id: 4 });
  });

  it("rejects bad plates, confidences and timestamps", () => {
    expect(ingestSchema.safeParse({ ...valid, plate_number: "CALL8800003222" }).success).toBe(false);
    expect(ingestSchema.safeParse({ ...valid, confidence: "1.5" }).success).toBe(false);
    expect(ingestSchema.safeParse({ ...valid, detected_at: "2026-01-01 10:00" }).success).toBe(false);
    expect(ingestSchema.safeParse({ ...valid, detected_at: new Date(Date.now() + 3_600_000).toISOString() }).success).toBe(false);
  });

  it("rejects non-object metadata", () => {
    expect(ingestSchema.safeParse({ ...valid, metadata: "[1,2]" }).success).toBe(false);
    expect(ingestSchema.safeParse({ ...valid, metadata: "{oops" }).success).toBe(false);
  });
});

describe("vehicleFormSchema", () => {
  it("turns empty optional fields into null", () => {
    const r = vehicleFormSchema.parse({ plateNumber: "UP32AB1234", vehicleClass: "CAR", ownerName: "A B", ownerPhone: "+91 98765 43210", ownerEmail: "", make: "" });
    expect(r.ownerEmail).toBeNull();
    expect(r.make).toBeNull();
  });
  it("validates phone and email", () => {
    expect(vehicleFormSchema.safeParse({ plateNumber: "UP32AB1234", vehicleClass: "CAR", ownerName: "A B", ownerPhone: "123" }).success).toBe(false);
    expect(vehicleFormSchema.safeParse({ plateNumber: "UP32AB1234", vehicleClass: "CAR", ownerName: "A B", ownerPhone: "9876543210", ownerEmail: "nope" }).success).toBe(false);
  });
});
