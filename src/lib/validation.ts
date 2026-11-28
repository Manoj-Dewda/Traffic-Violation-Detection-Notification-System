import { z } from "zod";
import { isValidPlate, normalizePlate } from "@/lib/plates";
import { vehicleClass, violationType } from "@/db/schema";

export const plateSchema = z
  .string()
  .trim()
  .min(4)
  .max(16)
  .transform(normalizePlate)
  .refine(isValidPlate, "Not a valid Indian registration number (e.g. UP32AB1234)");

const vehicleClassInput = z
  .string()
  .transform((v) => v.toUpperCase().replace(/[\s-]/g, "_"))
  .pipe(z.enum(vehicleClass.enumValues));

/** Payload sent by the edge detector to POST /api/v1/ingest/violations. */
export const ingestSchema = z.object({
  plate_number: plateSchema,
  violation_type: z.enum(violationType.enumValues),
  confidence: z.coerce.number().min(0).max(1),
  detected_at: z.iso
    .datetime({ offset: true })
    .transform((s) => new Date(s))
    .refine((d) => d.getTime() <= Date.now() + 5 * 60_000, "detected_at is in the future")
    .refine((d) => d.getTime() >= Date.now() - 30 * 86_400_000, "detected_at is older than 30 days"),
  vehicle_class: vehicleClassInput.optional(),
  metadata: z
    .string()
    .max(10_000)
    .optional()
    .transform((s, ctx) => {
      if (!s) return undefined;
      try {
        const parsed: unknown = JSON.parse(s);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
      } catch {}
      ctx.addIssue({ code: "custom", message: "metadata must be a JSON object" });
      return z.NEVER;
    }),
});

export const heartbeatSchema = z.object({
  version: z.string().max(32).optional(),
  uptime_s: z.number().nonnegative().optional(),
  frames_processed: z.number().int().nonnegative().optional(),
  fps: z.number().nonnegative().optional(),
  queue_size: z.number().int().nonnegative().optional(),
});

export const vehicleFormSchema = z.object({
  plateNumber: plateSchema,
  vehicleClass: z.enum(vehicleClass.enumValues),
  make: z.string().trim().max(80).optional().transform((v) => v || null),
  model: z.string().trim().max(80).optional().transform((v) => v || null),
  color: z.string().trim().max(40).optional().transform((v) => v || null),
  ownerName: z.string().trim().min(2, "Owner name is required").max(120),
  ownerPhone: z
    .string()
    .trim()
    .regex(/^\+?[\d\s-]{10,16}$/, "Enter a valid phone number, e.g. +91 98765 43210"),
  ownerEmail: z
    .union([z.literal(""), z.email("Enter a valid email")])
    .optional()
    .transform((v) => v || null),
  address: z.string().trim().max(300).optional().transform((v) => v || null),
});

export const cameraFormSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{3,32}$/, "Use 3-32 letters, digits or dashes, e.g. CAM-HZG-03"),
  name: z.string().trim().min(3).max(160),
  locationName: z.string().trim().min(2).max(120),
  latitude: z.coerce.number().min(-90).max(90).optional().or(z.literal("").transform(() => undefined)),
  longitude: z.coerce.number().min(-180).max(180).optional().or(z.literal("").transform(() => undefined)),
  speedLimitKmph: z.coerce.number().int().min(10).max(150).optional().or(z.literal("").transform(() => undefined)),
  authorityId: z.uuid().optional().or(z.literal("").transform(() => undefined)),
});

export const challanLookupSchema = z.object({
  plateNumber: plateSchema,
  phoneLast4: z.string().trim().regex(/^\d{4}$/, "Enter the last 4 digits of the registered mobile number"),
});
