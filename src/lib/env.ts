import "server-only";
import { z } from "zod";

/**
 * Server-side environment, validated once at startup so misconfiguration fails
 * loudly instead of surfacing as an obscure runtime error later.
 */
const schema = z.object({
  DATABASE_URL: z.string().url(),
  SESSION_SECRET: z.string().min(32, "SESSION_SECRET must be at least 32 characters"),
  APP_URL: z.string().url().optional(),
  /** Portfolio/demo deployments: shows demo logins, enables the simulator and the mock payment gateway. */
  DEMO_MODE: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  /** Signs public challan links. Falls back to SESSION_SECRET when unset. */
  CHALLAN_LINK_SECRET: z.string().min(32).optional(),

  // Detection pipeline tuning
  AUTO_CONFIRM_THRESHOLD: z.coerce.number().min(0).max(1).default(0.9),
  DEDUP_WINDOW_MINUTES: z.coerce.number().int().positive().default(10),
  CHALLAN_DUE_DAYS: z.coerce.number().int().positive().default(30),

  // Notifications (optional: when absent, notifications are recorded as SIMULATED)
  TWILIO_ACCOUNT_SID: z.string().optional(),
  TWILIO_AUTH_TOKEN: z.string().optional(),
  TWILIO_FROM_NUMBER: z.string().optional(),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().optional(),

  // Evidence storage (optional: Vercel Blob)
  BLOB_READ_WRITE_TOKEN: z.string().optional(),

  // Protects /api/cron/* (Vercel sends it as a Bearer token)
  CRON_SECRET: z.string().optional(),
});

function load() {
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return parsed.data;
}

export const env = load();

export const features = {
  sms: Boolean(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_FROM_NUMBER),
  email: Boolean(env.RESEND_API_KEY && env.EMAIL_FROM),
  blob: Boolean(env.BLOB_READ_WRITE_TOKEN),
  demo: env.DEMO_MODE,
};
