import type { VehicleClass, ViolationType } from "@/db/schema";

export interface ViolationRule {
  type: ViolationType;
  label: string;
  /** Section of the Motor Vehicles Act, 1988 (as amended in 2019). */
  section: string;
  /** Default fine in INR for a first offence. */
  fine: number;
  description: string;
  /** Vehicle classes the rule applies to (undefined = all). */
  appliesTo?: VehicleClass[];
}

export const VIOLATION_RULES: Record<ViolationType, ViolationRule> = {
  NO_HELMET: {
    type: "NO_HELMET",
    label: "Riding without helmet",
    section: "Sec 194D",
    fine: 1000,
    description: "Rider or pillion on a two-wheeler not wearing protective headgear.",
    appliesTo: ["MOTORCYCLE"],
  },
  WRONG_SIDE: {
    type: "WRONG_SIDE",
    label: "Wrong-side driving",
    section: "Sec 184",
    fine: 5000,
    description: "Vehicle moving against the permitted direction of traffic for its lane.",
  },
  RED_LIGHT: {
    type: "RED_LIGHT",
    label: "Red light jump",
    section: "Sec 184",
    fine: 5000,
    description: "Vehicle crossed the stop line while the signal was red.",
  },
  TRIPLE_RIDING: {
    type: "TRIPLE_RIDING",
    label: "Triple riding",
    section: "Sec 194C",
    fine: 1000,
    description: "More than two persons on a two-wheeler.",
    appliesTo: ["MOTORCYCLE"],
  },
  OVERSPEEDING: {
    type: "OVERSPEEDING",
    label: "Over-speeding",
    section: "Sec 183",
    fine: 2000,
    description: "Vehicle exceeded the posted speed limit for the road segment.",
  },
  NO_SEATBELT: {
    type: "NO_SEATBELT",
    label: "Driving without seatbelt",
    section: "Sec 194B",
    fine: 1000,
    description: "Driver or front passenger of a four-wheeler not wearing a seatbelt.",
    appliesTo: ["CAR", "TRUCK", "BUS"],
  },
};

export const VIOLATION_TYPES = Object.keys(VIOLATION_RULES) as ViolationType[];

export function violationLabel(type: ViolationType): string {
  return VIOLATION_RULES[type].label;
}

/**
 * Fine for a violation. Heavy vehicles pay double for over-speeding, as under the Act.
 * Repeat offences within the lookback window are charged double.
 */
export function calculateFine(
  type: ViolationType,
  opts: { vehicleClass?: VehicleClass | null; priorOffences?: number } = {},
): number {
  let fine = VIOLATION_RULES[type].fine;
  if (type === "OVERSPEEDING" && (opts.vehicleClass === "BUS" || opts.vehicleClass === "TRUCK")) {
    fine *= 2;
  }
  if ((opts.priorOffences ?? 0) > 0) {
    fine *= 2;
  }
  return fine;
}

export const VEHICLE_CLASS_LABELS: Record<VehicleClass, string> = {
  CAR: "Car",
  MOTORCYCLE: "Motorcycle",
  BUS: "Bus",
  TRUCK: "Truck",
  AUTO_RICKSHAW: "Auto-rickshaw",
};
