/**
 * Seeds the database with a realistic demo dataset: officers, Lucknow traffic
 * zones, cameras, a vehicle registry and ~45 days of detections, challans and
 * notifications.
 *
 *   npm run db:seed            # refuses to run if data already exists
 *   npm run db:seed -- --reset # wipes all tables first
 */
import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { config } from "dotenv";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as s from "../src/db/schema";
import { calculateFine } from "../src/lib/violations/catalog";

config({ path: [".env.local", ".env"], quiet: true });

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const client = postgres(url, { max: 1, prepare: false, onnotice: () => {} });
const db = drizzle(client, { schema: s });

// Deterministic PRNG so every seed produces the same demo story.
let seed = 20260214;
function rand() {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
}
const pick = <T,>(arr: readonly T[]) => arr[Math.floor(rand() * arr.length)];
function weighted<T>(entries: [T, number][]): T {
  const total = entries.reduce((a, [, w]) => a + w, 0);
  let r = rand() * total;
  for (const [v, w] of entries) if ((r -= w) <= 0) return v;
  return entries[entries.length - 1][0];
}

const DAY = 86_400_000;
const now = Date.now();

const AUTHORITIES = [
  { zone: "Zone 1", name: "Lucknow Traffic Police - Hazratganj", phone: "+91 79751 00340", email: "hazratganj.traffic@police.example.in" },
  { zone: "Zone 2", name: "Lucknow Traffic Police - Alambagh", phone: "+91 79993 15464", email: "alambagh.traffic@police.example.in" },
  { zone: "Zone 3", name: "Lucknow Traffic Police - Indira Nagar", phone: "+91 74899 22370", email: "indiranagar.traffic@police.example.in" },
  { zone: "Zone 4", name: "Lucknow Traffic Police - Gomti Nagar", phone: "+91 79751 00341", email: "gomtinagar.traffic@police.example.in" },
];

const CAMERAS = [
  { code: "CAM-HZG-01", name: "Hazratganj Crossing (North)", loc: "Hazratganj", lat: 26.8505, lng: 80.9462, zone: 0, speed: 40 },
  { code: "CAM-HZG-02", name: "GPO Circle", loc: "Hazratganj", lat: 26.8467, lng: 80.9422, zone: 0, speed: 40 },
  { code: "CAM-CHB-01", name: "Charbagh Railway Station Exit", loc: "Charbagh", lat: 26.8320, lng: 80.9235, zone: 1, speed: 30 },
  { code: "CAM-ALB-01", name: "Alambagh Bus Terminal", loc: "Alambagh", lat: 26.8143, lng: 80.9006, zone: 1, speed: 40 },
  { code: "CAM-IND-01", name: "Munshipulia Chauraha", loc: "Indira Nagar", lat: 26.8865, lng: 81.0005, zone: 2, speed: 50 },
  { code: "CAM-GMT-01", name: "Samta Mulak Chowk", loc: "Gomti Nagar", lat: 26.8601, lng: 80.9781, zone: 3, speed: 50 },
  { code: "CAM-GMT-02", name: "Lohia Path Flyover", loc: "Gomti Nagar", lat: 26.8559, lng: 80.9928, zone: 3, speed: 60 },
  { code: "CAM-ALG-01", name: "Kapoorthala Crossing", loc: "Aliganj", lat: 26.8873, lng: 80.9418, zone: 2, speed: 40, status: "MAINTENANCE" as const },
];

const FIRST = ["Aditya", "Sneha", "Mohit", "Ritu", "Sanjay", "Deepika", "Alok", "Priya", "Rahul", "Anjali", "Vikas", "Neha", "Amit", "Pooja", "Rohit", "Kavita", "Saurabh", "Shalini", "Arjun", "Meera", "Karan", "Nidhi", "Varun", "Swati", "Manish", "Ayesha", "Imran", "Farah", "Gurpreet", "Harsh"];
const LAST = ["Mishra", "Gupta", "Srivastava", "Pandey", "Kumar", "Singh", "Yadav", "Verma", "Tiwari", "Shukla", "Agarwal", "Saxena", "Khan", "Rastogi", "Dixit", "Tripathi", "Chauhan", "Awasthi"];
const AREAS = ["Indira Nagar", "Gomti Nagar", "Hazratganj", "Aliganj", "Mahanagar", "Alambagh", "Rajajipuram", "Jankipuram", "Vikas Nagar", "Ashiyana"];
const MAKES: Record<s.VehicleClass, [string, string][]> = {
  MOTORCYCLE: [["Hero", "Splendor+"], ["Honda", "Activa 6G"], ["Bajaj", "Pulsar 150"], ["TVS", "Apache RTR"], ["Royal Enfield", "Classic 350"]],
  CAR: [["Maruti Suzuki", "Swift"], ["Hyundai", "Creta"], ["Tata", "Nexon"], ["Mahindra", "XUV700"], ["Honda", "City"], ["Kia", "Seltos"]],
  BUS: [["Tata", "Starbus"], ["Ashok Leyland", "Viking"]],
  TRUCK: [["Tata", "LPT 1613"], ["Eicher", "Pro 2049"]],
  AUTO_RICKSHAW: [["Bajaj", "RE Compact"], ["Piaggio", "Ape City"]],
};
const COLORS = ["White", "Black", "Silver", "Red", "Blue", "Grey"];

function plate(i: number): string {
  const series = String.fromCharCode(65 + (i % 26)) + String.fromCharCode(65 + ((i * 7) % 26));
  return `UP32${series}${String(1000 + ((i * 7919) % 9000)).padStart(4, "0")}`;
}

function apiKey() {
  const alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let out = "";
  for (const b of randomBytes(64)) if (b < 248 && out.length < 32) out += alphabet[b % 62];
  return `tvds_live_${out}`;
}

async function main() {
  if (process.env.VERCEL_ENV) {
    throw new Error("Refusing to seed demo data from inside a Vercel build. Run `npm run db:seed` from your machine.");
  }
  if (process.env.DEMO_MODE !== "true") {
    console.warn("Note: seeded accounts use public demo passwords. Use them only with DEMO_MODE=true deployments.\n");
  }
  const reset = process.argv.includes("--reset");
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(s.users);
  if (n > 0 && !reset) {
    console.log("Database already seeded. Re-run with --reset to wipe and reseed.");
    return;
  }
  if (reset) {
    await db.execute(sql`truncate table audit_logs, notifications, challans, violations, vehicles, cameras, authorities, users, sequences restart identity cascade`);
  }

  // Users ------------------------------------------------------------------
  const [admin, officer, officer2] = await db
    .insert(s.users)
    .values([
      { name: "Control Room Admin", email: "admin@tvds.dev", passwordHash: await bcrypt.hash("Admin@123", 12), role: "ADMIN" },
      { name: "Insp. Rakesh Verma", email: "officer@tvds.dev", passwordHash: await bcrypt.hash("Officer@123", 12), role: "OFFICER" },
      { name: "SI Priya Saxena", email: "priya.saxena@tvds.dev", passwordHash: await bcrypt.hash(randomBytes(12).toString("hex"), 12), role: "OFFICER" },
    ])
    .returning();
  const reviewers = [admin, officer, officer2];

  // Authorities & cameras --------------------------------------------------
  const authorities = await db.insert(s.authorities).values(AUTHORITIES).returning();
  const keys: Record<string, string> = {};
  const cameras = await db
    .insert(s.cameras)
    .values(
      CAMERAS.map((c) => {
        const key = apiKey();
        keys[c.code] = key;
        return {
          code: c.code,
          name: c.name,
          locationName: c.loc,
          latitude: c.lat,
          longitude: c.lng,
          speedLimitKmph: c.speed,
          status: (c.status ?? "ACTIVE") as s.Camera["status"],
          authorityId: authorities[c.zone].id,
          apiKeyHash: createHash("sha256").update(key).digest("hex"),
          apiKeyPrefix: key.slice(0, 14),
          lastSeenAt: c.status ? new Date(now - 3 * DAY) : new Date(now - Math.floor(rand() * 90_000)),
          lastHeartbeat: c.status ? null : { version: "1.0.0", fps: Math.round(18 + rand() * 10), frames_processed: Math.floor(rand() * 2e6), queue_size: 0 },
        };
      }),
    )
    .returning();

  // Vehicles ---------------------------------------------------------------
  const vehicleRows = Array.from({ length: 80 }, (_, i) => {
    const cls = weighted<s.VehicleClass>([["MOTORCYCLE", 45], ["CAR", 38], ["AUTO_RICKSHAW", 8], ["TRUCK", 5], ["BUS", 4]]);
    const [make, model] = pick(MAKES[cls]);
    const first = pick(FIRST);
    const last = pick(LAST);
    return {
      plateNumber: plate(i),
      vehicleClass: cls,
      make,
      model,
      color: pick(COLORS),
      ownerName: `${first} ${last}`,
      ownerPhone: `+91 ${7 + Math.floor(rand() * 3)}${String(Math.floor(rand() * 1e4)).padStart(4, "0")} ${String(Math.floor(rand() * 1e5)).padStart(5, "0")}`,
      ownerEmail: rand() < 0.6 ? `${first}.${last}${i}@example.com`.toLowerCase() : null,
      address: `${Math.floor(rand() * 900) + 10}, ${pick(AREAS)}, Lucknow, UP`,
    };
  });
  const vehicles = await db.insert(s.vehicles).values(vehicleRows).returning();

  // Violations, challans, notifications ------------------------------------
  const activeCameras = cameras.filter((c) => c.status === "ACTIVE");
  const counters = { violation: new Map<number, number>(), challan: new Map<number, number>() };
  const next = (m: Map<number, number>, y: number) => {
    const v = (m.get(y) ?? 0) + 1;
    m.set(y, v);
    return v;
  };

  const TOTAL = 520;
  type V = typeof s.violations.$inferInsert;
  type C = typeof s.challans.$inferInsert;
  const violationRows: V[] = [];
  const challanDrafts: (Omit<C, "violationId"> & { violationIdx: number })[] = [];
  const priorByVehicleType = new Map<string, number>();

  // Generate oldest first so repeat-offence pricing is correct.
  const times = Array.from({ length: TOTAL }, () => {
    const daysAgo = Math.pow(rand(), 1.3) * 45;
    const d = new Date(now - daysAgo * DAY);
    // Bias toward the morning and evening rush hours (IST).
    const hourIst = weighted<number>([[8, 9], [9, 12], [10, 8], [12, 4], [14, 4], [17, 9], [18, 12], [19, 8], [21, 3], [23, 1], [2, 1]]);
    d.setUTCHours((hourIst + 24 - 5) % 24, Math.floor(rand() * 60), Math.floor(rand() * 60), 0);
    if (d.getTime() > now) d.setTime(now - rand() * 3_600_000);
    return d;
  }).sort((a, b) => a.getTime() - b.getTime());

  for (let i = 0; i < TOTAL; i++) {
    const detectedAt = times[i];
    const camera = weighted(activeCameras.map((c, idx) => [c, [10, 6, 9, 5, 7, 8, 6][idx] ?? 5] as [typeof c, number]));
    const registered = rand() < 0.9;
    const vehicle = registered ? pick(vehicles) : null;
    const cls = vehicle?.vehicleClass ?? weighted<s.VehicleClass>([["MOTORCYCLE", 6], ["CAR", 4]]);
    const twoWheeler = cls === "MOTORCYCLE";
    const type = twoWheeler
      ? weighted<s.ViolationType>([["NO_HELMET", 50], ["WRONG_SIDE", 15], ["TRIPLE_RIDING", 12], ["RED_LIGHT", 13], ["OVERSPEEDING", 10]])
      : weighted<s.ViolationType>([["WRONG_SIDE", 25], ["RED_LIGHT", 30], ["OVERSPEEDING", 25], ["NO_SEATBELT", 20]]);
    const confidence = Math.round((0.55 + Math.pow(rand(), 0.6) * 0.44) * 1000) / 1000;
    const ageDays = (now - detectedAt.getTime()) / DAY;

    let status: s.ViolationStatus;
    let autoConfirmed = false;
    if (!vehicle) status = ageDays < 4 ? "PENDING_REVIEW" : rand() < 0.7 ? "REJECTED" : "PENDING_REVIEW";
    else if (confidence >= 0.9) {
      status = "CONFIRMED";
      autoConfirmed = true;
    } else if (ageDays < 3 && rand() < 0.75) status = "PENDING_REVIEW";
    else status = rand() < 0.88 ? "CONFIRMED" : "REJECTED";
    if (status === "PENDING_REVIEW" && ageDays > 6) status = vehicle ? "CONFIRMED" : "REJECTED";

    const year = detectedAt.getUTCFullYear();
    const reviewer = pick(reviewers);
    const reviewedAt = status === "PENDING_REVIEW" ? null : new Date(detectedAt.getTime() + (autoConfirmed ? 2000 : rand() * 8 * 3_600_000));
    violationRows.push({
      reference: `VIO-${year}-${String(next(counters.violation, year)).padStart(6, "0")}`,
      plateNumber: vehicle?.plateNumber ?? `UP32${pick(["Z", "Q", "X"])}${pick(["A", "K", "M"])}${String(Math.floor(rand() * 9000) + 1000)}`,
      vehicleId: vehicle?.id ?? null,
      cameraId: camera.id,
      type,
      confidence,
      vehicleClass: cls,
      detectedAt,
      metadata: {
        track_id: Math.floor(rand() * 5000),
        ocr_confidence: Math.round((confidence - 0.02 + rand() * 0.04) * 100) / 100,
        detector_version: "1.0.0",
        ...(type === "OVERSPEEDING" ? { speed_kmph: (camera.speedLimitKmph ?? 50) + 8 + Math.floor(rand() * 35) } : {}),
      },
      status,
      autoConfirmed,
      reviewedById: status !== "PENDING_REVIEW" && !autoConfirmed ? reviewer.id : null,
      reviewedAt,
      reviewNote: status === "REJECTED" ? pick(["Plate unreadable in evidence", "False positive: rider wearing helmet", "Emergency vehicle", "Duplicate of earlier report"]) : null,
      createdAt: detectedAt,
    });

    if (status === "CONFIRMED" && vehicle && reviewedAt) {
      const key = `${vehicle.id}:${type}`;
      const prior = priorByVehicleType.get(key) ?? 0;
      priorByVehicleType.set(key, prior + 1);
      const issuedYear = reviewedAt.getUTCFullYear();
      const dueDate = new Date(reviewedAt.getTime() + 30 * DAY);
      const issuedAgo = (now - reviewedAt.getTime()) / DAY;
      const paid = rand() < Math.min(0.85, 0.2 + issuedAgo / 30);
      const cancelled = !paid && rand() < 0.03;
      const paidAt = paid ? new Date(Math.min(now - 60_000, reviewedAt.getTime() + rand() * Math.max(1, issuedAgo) * DAY)) : null;
      challanDrafts.push({
        violationIdx: i,
        challanNumber: `UP-LKO-${issuedYear}-${String(next(counters.challan, issuedYear)).padStart(6, "0")}`,
        vehicleId: vehicle.id,
        amount: calculateFine(type, { vehicleClass: vehicle.vehicleClass, priorOffences: prior }),
        status: paid ? "PAID" : cancelled ? "CANCELLED" : "UNPAID",
        issuedAt: reviewedAt,
        dueDate,
        paidAt,
        paymentReference: paid ? `PAY${randomBytes(5).toString("hex").toUpperCase()}` : null,
        createdAt: reviewedAt,
      });
    }
  }

  const insertedViolations: { id: string }[] = [];
  for (let i = 0; i < violationRows.length; i += 200) {
    insertedViolations.push(...(await db.insert(s.violations).values(violationRows.slice(i, i + 200)).returning({ id: s.violations.id })));
  }

  const challanRows = challanDrafts.map(({ violationIdx, ...c }) => ({ ...c, violationId: insertedViolations[violationIdx].id }));
  const insertedChallans = await db.insert(s.challans).values(challanRows).returning();

  const vehicleById = new Map(vehicles.map((v) => [v.id, v]));
  const notificationRows: (typeof s.notifications.$inferInsert)[] = [];
  for (const c of insertedChallans) {
    const v = vehicleById.get(c.vehicleId)!;
    notificationRows.push({
      violationId: c.violationId,
      challanId: c.id,
      channel: "SMS",
      recipientType: "VIOLATOR",
      recipient: v.ownerPhone,
      body: `e-Challan ${c.challanNumber}: ${v.plateNumber}. Fine Rs ${c.amount}. View & pay online.`,
      status: rand() < 0.97 ? "SIMULATED" : "FAILED",
      error: null,
      createdAt: c.issuedAt,
    });
    if (v.ownerEmail) {
      notificationRows.push({
        violationId: c.violationId,
        challanId: c.id,
        channel: "EMAIL",
        recipientType: "VIOLATOR",
        recipient: v.ownerEmail,
        subject: `e-Challan ${c.challanNumber} issued for vehicle ${v.plateNumber}`,
        body: `Dear ${v.ownerName}, a traffic violation was recorded for your vehicle ${v.plateNumber}.`,
        status: "SIMULATED",
        createdAt: c.issuedAt,
      });
    }
    if (c.status === "PAID") {
      notificationRows.push({
        violationId: c.violationId,
        challanId: c.id,
        channel: "SMS",
        recipientType: "VIOLATOR",
        recipient: v.ownerPhone,
        body: `Payment received for e-Challan ${c.challanNumber} (Rs ${c.amount}). Ref ${c.paymentReference}.`,
        status: "SIMULATED",
        createdAt: c.paidAt!,
      });
    }
  }
  for (let i = 0; i < notificationRows.length; i += 300) {
    await db.insert(s.notifications).values(notificationRows.slice(i, i + 300));
  }

  await db.insert(s.sequences).values([
    ...[...counters.violation].map(([y, v]) => ({ name: `violation:${y}`, value: v })),
    ...[...counters.challan].map(([y, v]) => ({ name: `challan:${y}`, value: v })),
  ]);

  await db.insert(s.auditLogs).values([
    { actorLabel: "system", action: "system.seeded", entityType: "system", details: { violations: TOTAL, challans: insertedChallans.length } },
  ]);

  console.log(`Seeded ${vehicles.length} vehicles, ${cameras.length} cameras, ${TOTAL} violations, ${insertedChallans.length} challans, ${notificationRows.length} notifications.\n`);
  console.log("Demo logins:");
  console.log("  admin@tvds.dev    / Admin@123   (ADMIN)");
  console.log("  officer@tvds.dev  / Officer@123 (OFFICER)\n");
  console.log("Camera API keys (shown once; rotate any of them from the dashboard):");
  for (const [code, key] of Object.entries(keys)) console.log(`  ${code.padEnd(11)} ${key}`);
}

main()
  .then(() => client.end())
  .catch(async (err) => {
    console.error(err);
    await client.end();
    process.exit(1);
  });
