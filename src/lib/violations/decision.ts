import type { ViolationStatus } from "@/db/schema";

export interface DecisionInput {
  confidence: number;
  threshold: number;
  vehicleRegistered: boolean;
  cameraActive: boolean;
  /** An evidence photo was stored. Challans must be backed by evidence to skip review. */
  hasEvidence: boolean;
}

export interface Decision {
  status: ViolationStatus;
  autoConfirmed: boolean;
  reason: string;
}

/**
 * Human-in-the-loop policy: only high-confidence detections on registered
 * vehicles from healthy cameras skip manual review. Everything else is queued
 * for an officer, so a misread plate never produces a challan on its own.
 */
export function decideInitialStatus(input: DecisionInput): Decision {
  if (!input.cameraActive) {
    return { status: "PENDING_REVIEW", autoConfirmed: false, reason: "Camera is not in ACTIVE state" };
  }
  if (!input.hasEvidence) {
    return { status: "PENDING_REVIEW", autoConfirmed: false, reason: "No evidence image attached" };
  }
  if (!input.vehicleRegistered) {
    return { status: "PENDING_REVIEW", autoConfirmed: false, reason: "Plate not found in vehicle registry" };
  }
  if (input.confidence < input.threshold) {
    return {
      status: "PENDING_REVIEW",
      autoConfirmed: false,
      reason: `Confidence ${(input.confidence * 100).toFixed(0)}% below auto-confirm threshold ${(input.threshold * 100).toFixed(0)}%`,
    };
  }
  return { status: "CONFIRMED", autoConfirmed: true, reason: "High-confidence detection on registered vehicle" };
}

export function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

export function isOverdue(challan: { status: string; dueDate: Date }, now = new Date()): boolean {
  return challan.status === "UNPAID" && challan.dueDate.getTime() < now.getTime();
}
