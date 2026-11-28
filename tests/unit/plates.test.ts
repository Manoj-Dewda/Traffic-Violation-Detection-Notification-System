import { describe, expect, it } from "vitest";
import { formatPlate, isValidPlate, normalizePlate } from "@/lib/plates";

describe("normalizePlate", () => {
  it("uppercases and strips separators", () => {
    expect(normalizePlate(" up-32 ab 1234 ")).toBe("UP32AB1234");
    expect(normalizePlate("dl.3c.af.0001")).toBe("DL3CAF0001");
  });
});

describe("isValidPlate", () => {
  it.each(["UP32AB1234", "DL3CAF0001", "MH12DE1234", "KA01A1234", "UP321234", "22BH1234AA", "21 BH 0001 A"])("accepts %s", (p) => {
    expect(isValidPlate(p)).toBe(true);
  });

  it.each(["", "1234", "CALL8800003222", "13CA2927", "UP32ABCD1234", "U32AB1234", "UP32AB123"])("rejects %s", (p) => {
    expect(isValidPlate(p)).toBe(false);
  });
});

describe("formatPlate", () => {
  it("spaces standard plates", () => {
    expect(formatPlate("UP32AB1234")).toBe("UP 32 AB 1234");
    expect(formatPlate("UP321234")).toBe("UP 32 1234");
  });
  it("spaces Bharat-series plates", () => {
    expect(formatPlate("22BH1234AA")).toBe("22 BH 1234 AA");
  });
  it("returns unknown formats unchanged", () => {
    expect(formatPlate("hello")).toBe("HELLO");
  });
});
