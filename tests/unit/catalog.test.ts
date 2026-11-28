import { describe, expect, it } from "vitest";
import { calculateFine, VIOLATION_RULES, VIOLATION_TYPES } from "@/lib/violations/catalog";

describe("calculateFine", () => {
  it("uses the base fine for a first offence", () => {
    expect(calculateFine("NO_HELMET")).toBe(1000);
    expect(calculateFine("WRONG_SIDE", { vehicleClass: "CAR" })).toBe(5000);
  });

  it("doubles over-speeding fines for heavy vehicles", () => {
    expect(calculateFine("OVERSPEEDING", { vehicleClass: "CAR" })).toBe(2000);
    expect(calculateFine("OVERSPEEDING", { vehicleClass: "TRUCK" })).toBe(4000);
    expect(calculateFine("OVERSPEEDING", { vehicleClass: "BUS" })).toBe(4000);
  });

  it("doubles fines for repeat offenders", () => {
    expect(calculateFine("RED_LIGHT", { priorOffences: 1 })).toBe(10000);
    expect(calculateFine("OVERSPEEDING", { vehicleClass: "TRUCK", priorOffences: 3 })).toBe(8000);
  });

  it("has a positive fine, label and section for every type", () => {
    for (const t of VIOLATION_TYPES) {
      expect(VIOLATION_RULES[t].fine).toBeGreaterThan(0);
      expect(VIOLATION_RULES[t].label).not.toHaveLength(0);
      expect(VIOLATION_RULES[t].section).toMatch(/^Sec \d+/);
    }
  });
});
