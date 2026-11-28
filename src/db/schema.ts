import { relations } from "drizzle-orm";
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

// ---------------------------------------------------------------------------
// Enums
// ---------------------------------------------------------------------------

export const userRole = pgEnum("user_role", ["ADMIN", "OFFICER"]);

export const vehicleClass = pgEnum("vehicle_class", ["CAR", "MOTORCYCLE", "BUS", "TRUCK", "AUTO_RICKSHAW"]);

export const violationType = pgEnum("violation_type", [
  "NO_HELMET",
  "WRONG_SIDE",
  "RED_LIGHT",
  "TRIPLE_RIDING",
  "OVERSPEEDING",
  "NO_SEATBELT",
]);

export const violationStatus = pgEnum("violation_status", ["PENDING_REVIEW", "CONFIRMED", "REJECTED"]);

export const challanStatus = pgEnum("challan_status", ["UNPAID", "PAID", "CANCELLED"]);

export const cameraStatus = pgEnum("camera_status", ["ACTIVE", "MAINTENANCE", "DISABLED"]);

export const notificationChannel = pgEnum("notification_channel", ["SMS", "EMAIL"]);

export const notificationRecipient = pgEnum("notification_recipient", ["VIOLATOR", "AUTHORITY"]);

export const notificationStatus = pgEnum("notification_status", ["SENT", "FAILED", "SIMULATED"]);

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 120 }).notNull(),
  email: varchar("email", { length: 254 }).notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: userRole("role").notNull().default("OFFICER"),
  active: boolean("active").notNull().default(true),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  ...timestamps,
});

/** Traffic police zone responsible for a set of cameras. */
export const authorities = pgTable("authorities", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 160 }).notNull(),
  zone: varchar("zone", { length: 80 }).notNull(),
  phone: varchar("phone", { length: 20 }).notNull(),
  email: varchar("email", { length: 254 }).notNull(),
  ...timestamps,
});

/** An edge device (CCTV + detector) that reports violations through the ingest API. */
export const cameras = pgTable(
  "cameras",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: varchar("code", { length: 32 }).notNull().unique(),
    name: varchar("name", { length: 160 }).notNull(),
    locationName: varchar("location_name", { length: 120 }).notNull(),
    latitude: doublePrecision("latitude"),
    longitude: doublePrecision("longitude"),
    speedLimitKmph: integer("speed_limit_kmph"),
    status: cameraStatus("status").notNull().default("ACTIVE"),
    authorityId: uuid("authority_id").references(() => authorities.id, { onDelete: "set null" }),
    /** SHA-256 of the API key. The raw key is shown exactly once, at creation/rotation. */
    apiKeyHash: varchar("api_key_hash", { length: 64 }).notNull().unique(),
    /** First characters of the key, so operators can tell keys apart. */
    apiKeyPrefix: varchar("api_key_prefix", { length: 24 }).notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    lastHeartbeat: jsonb("last_heartbeat").$type<Record<string, unknown>>(),
    ...timestamps,
  },
  (t) => [index("cameras_authority_idx").on(t.authorityId)],
);

export const vehicles = pgTable(
  "vehicles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    plateNumber: varchar("plate_number", { length: 16 }).notNull(),
    vehicleClass: vehicleClass("vehicle_class").notNull(),
    make: varchar("make", { length: 80 }),
    model: varchar("model", { length: 80 }),
    color: varchar("color", { length: 40 }),
    ownerName: varchar("owner_name", { length: 120 }).notNull(),
    ownerPhone: varchar("owner_phone", { length: 20 }).notNull(),
    ownerEmail: varchar("owner_email", { length: 254 }),
    address: text("address"),
    ...timestamps,
  },
  (t) => [uniqueIndex("vehicles_plate_idx").on(t.plateNumber)],
);

export const violations = pgTable(
  "violations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Human-friendly reference, e.g. VIO-2026-000123 */
    reference: varchar("reference", { length: 24 }).notNull().unique(),
    /** Plate as read by OCR (normalized). Kept even if no registered vehicle matches. */
    plateNumber: varchar("plate_number", { length: 16 }).notNull(),
    vehicleId: uuid("vehicle_id").references(() => vehicles.id, { onDelete: "set null" }),
    cameraId: uuid("camera_id")
      .notNull()
      .references(() => cameras.id, { onDelete: "restrict" }),
    type: violationType("type").notNull(),
    confidence: real("confidence").notNull(),
    vehicleClass: vehicleClass("vehicle_class"),
    detectedAt: timestamp("detected_at", { withTimezone: true }).notNull(),
    imageUrl: text("image_url"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    status: violationStatus("status").notNull().default("PENDING_REVIEW"),
    autoConfirmed: boolean("auto_confirmed").notNull().default(false),
    reviewedById: uuid("reviewed_by_id").references(() => users.id, { onDelete: "set null" }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reviewNote: text("review_note"),
    ...timestamps,
  },
  (t) => [
    index("violations_status_idx").on(t.status),
    index("violations_detected_at_idx").on(t.detectedAt),
    index("violations_plate_idx").on(t.plateNumber),
    index("violations_camera_idx").on(t.cameraId),
    // Speeds up the ingest de-duplication lookup.
    index("violations_dedup_idx").on(t.plateNumber, t.type, t.cameraId, t.detectedAt),
  ],
);

export const challans = pgTable(
  "challans",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** e.g. UP-LKO-2026-004512 */
    challanNumber: varchar("challan_number", { length: 32 }).notNull().unique(),
    violationId: uuid("violation_id")
      .notNull()
      .unique()
      .references(() => violations.id, { onDelete: "cascade" }),
    vehicleId: uuid("vehicle_id")
      .notNull()
      .references(() => vehicles.id, { onDelete: "restrict" }),
    amount: integer("amount").notNull(),
    status: challanStatus("status").notNull().default("UNPAID"),
    issuedAt: timestamp("issued_at", { withTimezone: true }).notNull().defaultNow(),
    dueDate: timestamp("due_date", { withTimezone: true }).notNull(),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    paymentReference: varchar("payment_reference", { length: 64 }),
    lastReminderAt: timestamp("last_reminder_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [index("challans_status_idx").on(t.status), index("challans_vehicle_idx").on(t.vehicleId)],
);

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    violationId: uuid("violation_id").references(() => violations.id, { onDelete: "cascade" }),
    challanId: uuid("challan_id").references(() => challans.id, { onDelete: "cascade" }),
    channel: notificationChannel("channel").notNull(),
    recipientType: notificationRecipient("recipient_type").notNull(),
    recipient: varchar("recipient", { length: 254 }).notNull(),
    subject: varchar("subject", { length: 200 }),
    body: text("body").notNull(),
    status: notificationStatus("status").notNull(),
    providerMessageId: varchar("provider_message_id", { length: 120 }),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("notifications_created_idx").on(t.createdAt)],
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
    /** "system", "camera:<code>", "citizen" when not a logged-in user */
    actorLabel: varchar("actor_label", { length: 80 }).notNull(),
    action: varchar("action", { length: 64 }).notNull(),
    entityType: varchar("entity_type", { length: 32 }).notNull(),
    entityId: varchar("entity_id", { length: 64 }),
    details: jsonb("details").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("audit_created_idx").on(t.createdAt)],
);

/** Fixed-window counters shared by every serverless instance (login + citizen lookup throttling). */
export const rateLimits = pgTable("rate_limits", {
  key: varchar("key", { length: 200 }).primaryKey(),
  count: integer("count").notNull().default(0),
  resetAt: timestamp("reset_at", { withTimezone: true }).notNull(),
});

// Monotonic sequences for human-readable reference numbers.
export const sequences = pgTable("sequences", {
  name: varchar("name", { length: 40 }).primaryKey(),
  value: integer("value").notNull().default(0),
});

// ---------------------------------------------------------------------------
// Relations (for the relational query API)
// ---------------------------------------------------------------------------

export const authoritiesRelations = relations(authorities, ({ many }) => ({
  cameras: many(cameras),
}));

export const camerasRelations = relations(cameras, ({ one, many }) => ({
  authority: one(authorities, { fields: [cameras.authorityId], references: [authorities.id] }),
  violations: many(violations),
}));

export const vehiclesRelations = relations(vehicles, ({ many }) => ({
  violations: many(violations),
  challans: many(challans),
}));

export const violationsRelations = relations(violations, ({ one, many }) => ({
  vehicle: one(vehicles, { fields: [violations.vehicleId], references: [vehicles.id] }),
  camera: one(cameras, { fields: [violations.cameraId], references: [cameras.id] }),
  reviewedBy: one(users, { fields: [violations.reviewedById], references: [users.id] }),
  challan: one(challans, { fields: [violations.id], references: [challans.violationId] }),
  notifications: many(notifications),
}));

export const challansRelations = relations(challans, ({ one, many }) => ({
  violation: one(violations, { fields: [challans.violationId], references: [violations.id] }),
  vehicle: one(vehicles, { fields: [challans.vehicleId], references: [vehicles.id] }),
  notifications: many(notifications),
}));

export const notificationsRelations = relations(notifications, ({ one }) => ({
  violation: one(violations, { fields: [notifications.violationId], references: [violations.id] }),
  challan: one(challans, { fields: [notifications.challanId], references: [challans.id] }),
}));

export const auditLogsRelations = relations(auditLogs, ({ one }) => ({
  actor: one(users, { fields: [auditLogs.actorId], references: [users.id] }),
}));

export type User = typeof users.$inferSelect;
export type Camera = typeof cameras.$inferSelect;
export type Vehicle = typeof vehicles.$inferSelect;
export type Violation = typeof violations.$inferSelect;
export type Challan = typeof challans.$inferSelect;
export type Notification = typeof notifications.$inferSelect;
export type Authority = typeof authorities.$inferSelect;
export type ViolationType = (typeof violationType.enumValues)[number];
export type ViolationStatus = (typeof violationStatus.enumValues)[number];
export type ChallanStatus = (typeof challanStatus.enumValues)[number];
export type VehicleClass = (typeof vehicleClass.enumValues)[number];
export type UserRole = (typeof userRole.enumValues)[number];
