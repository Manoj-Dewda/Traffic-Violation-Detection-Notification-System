# Sentinel: Traffic Violation Detection & e-Challan Platform

[![CI](https://github.com/Manoj-Dewda/Traffic-Violation-Detection-Notification-System/actions/workflows/ci.yml/badge.svg)](https://github.com/Manoj-Dewda/Traffic-Violation-Detection-Notification-System/actions/workflows/ci.yml)
![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=nextdotjs)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169e1?logo=postgresql&logoColor=white)
![Python](https://img.shields.io/badge/Python-YOLOv8%20%2B%20EasyOCR-3776ab?logo=python&logoColor=white)

An end-to-end system that detects traffic violations from CCTV video with computer vision,
routes them through a human-in-the-loop review workflow, issues e-challans and notifies
vehicle owners by SMS and email, with a citizen portal to view evidence and pay online.

**Live demo:** _add your Vercel URL here_. The sign-in page is pre-filled with a demo officer account.

![Officer dashboard](docs/screenshots/dashboard.png)

---

## What it does

| | |
|---|---|
| **Edge detection** (Python) | YOLOv8 + ByteTrack follow every vehicle in an RTSP/video feed. Rule engines flag **wrong-side driving**, **red-light jumps** and **riding without a helmet**. EasyOCR reads Indian number plates, voting across frames for the most reliable read. |
| **Secure ingestion** | Each camera authenticates with its own revocable API key (stored hashed). Events are validated, rate limited and de-duplicated, and evidence photos go to object storage. The edge client retries with backoff and spools to disk when offline. |
| **Human-in-the-loop** | High-confidence detections on registered vehicles are auto-confirmed. Low confidence, unknown plates or cameras in maintenance land in an **officer review queue**, where the plate can be corrected before a challan is issued. A misread plate never fines anyone by itself. |
| **e-Challans** | Fines follow the Motor Vehicles Act schedule, with heavy-vehicle and **repeat-offender** multipliers. Officers can record counter payments or cancel challans, and a daily cron job reminds owners about overdue challans. |
| **Notifications** | SMS (Twilio) and email (Resend) to the owner and the responsible traffic zone, each attempt logged with its delivery status. Without credentials, messages are recorded as `SIMULATED`, so the app runs anywhere. |
| **Citizen portal** | Owners look up challans with *plate + last 4 digits of their phone*, see the evidence frame and pay. Public links are HMAC-signed, so sequential challan numbers can't be enumerated. |
| **Operations console** | KPIs, daily trends, violation mix, hotspots, time-of-day distribution, camera fleet health, vehicle registry, CSV export, user management and a full **audit trail**. |

<table>
  <tr>
    <td><img src="docs/screenshots/review-queue.png" alt="Review queue" /></td>
    <td><img src="docs/screenshots/violation-detail.png" alt="Violation review" /></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/cameras.png" alt="Camera fleet" /></td>
    <td><img src="docs/screenshots/citizen-portal.png" alt="Citizen portal" /></td>
  </tr>
</table>

## Architecture

```mermaid
flowchart LR
  subgraph Edge["Roadside edge device (Python)"]
    CAM[CCTV / RTSP] --> DET[YOLOv8 + ByteTrack]
    DET --> RULES[Rule engines<br/>wrong-side · red-light · helmet]
    RULES --> OCR[EasyOCR plate voting]
    OCR --> CLIENT[API client<br/>retry + offline spool]
  end

  subgraph Vercel["Next.js 16 on Vercel"]
    INGEST["/api/v1/ingest<br/>auth · validate · dedupe"]
    SVC[Violation service<br/>decision policy · challans]
    UI[Officer console<br/>RSC + Server Actions]
    PORTAL[Citizen portal]
    CRON[Daily cron<br/>overdue reminders]
  end

  CLIENT -- "HTTPS multipart<br/>Bearer camera key" --> INGEST
  INGEST --> SVC
  UI --> SVC
  PORTAL --> SVC
  CRON --> SVC
  SVC --> PG[(PostgreSQL<br/>Neon)]
  INGEST --> BLOB[(Vercel Blob<br/>evidence)]
  SVC --> MSG[Twilio SMS · Resend email]
```

**Why this split?** GPU-heavy inference runs where the video is, so raw footage never
leaves the junction and bandwidth stays tiny. The cloud receives only compact, signed
events, which lets the control plane run on serverless functions with a managed
database and scale to zero.

### Detection lifecycle

```mermaid
stateDiagram-v2
  [*] --> Ingested: camera POSTs detection
  Ingested --> Duplicate: same plate + type + camera within window
  Ingested --> CONFIRMED: confidence ≥ threshold AND plate registered AND camera active
  Ingested --> PENDING_REVIEW: otherwise
  PENDING_REVIEW --> CONFIRMED: officer confirms (may correct plate)
  PENDING_REVIEW --> REJECTED: officer rejects with reason
  CONFIRMED --> Challan: fine computed, owner + zone notified
  Challan --> PAID: citizen pays online / counter payment
  Challan --> CANCELLED: officer cancels with reason
```

## Tech stack

**Web platform:** Next.js 16 (App Router, React Server Components, Server Actions) · React 19 · TypeScript (strict) · Tailwind CSS 4 · PostgreSQL + Drizzle ORM · Zod · JWT sessions with `jose` + bcrypt · Recharts · Vercel Blob & Cron · Twilio · Resend

**Edge detector:** Python 3.10+ · Ultralytics YOLOv8 · ByteTrack · EasyOCR · OpenCV · requests · Docker

**Quality:** Vitest (unit) · Playwright (end-to-end) · pytest (130 tests) · ESLint · Ruff · GitHub Actions CI

## Engineering highlights

- **Idempotent, race-safe ingestion.** Duplicate detection runs inside a transaction
  guarded by a Postgres advisory lock keyed on camera + plate + type, so two edge
  retries arriving at the same time can't create two violations.
- **Defence in depth for auth.** `proxy.ts` does a cheap optimistic redirect. Every page,
  server action and route handler re-checks the session against the database in a
  data access layer (`src/lib/auth/dal.ts`), so deactivated users lose access
  immediately. Admin-only actions are enforced on the server, not just hidden in the UI.
- **Secrets handled properly.** Camera API keys are high-entropy, shown once and stored
  as SHA-256. Passwords use bcrypt, with constant-time behaviour for unknown emails.
  Only *failed* logins count toward lockout.
- **Privacy on public pages.** Ownership is verified with the phone number and the
  error message is identical for "no such plate" and "wrong phone". Owner names are
  masked, and challan links carry an HMAC token checked with `timingSafeEqual`.
- **Brute-force resistant.** Login lockout and citizen lookups use a Postgres-backed
  rate limiter shared by every serverless instance, with a per-plate cap on failed
  phone guesses, so attackers can't spread attempts across instances or IPs.
- **Evidence-backed fines only.** A detection without a stored evidence photo always
  goes to manual review; the ingest path also cleans up uploads orphaned by duplicates.
- **Safe uploads and exports.** Evidence images are checked by magic bytes, not the
  client's content type, and capped at 4 MB. CSV export neutralises spreadsheet
  formula injection.
- **Notifications never break the core flow.** Sends happen after the response via
  `after()`. Each attempt is logged, and a provider outage can't roll back a challan.
- **Validated configuration.** Environment variables are parsed with Zod at startup,
  and integrations degrade gracefully (simulated SMS/email, local evidence storage).
- **Accessible, responsive UI.** Semantic tables, labelled controls, focus rings,
  reduced-motion support, a mobile navigation drawer, and a chart palette validated for
  colour-vision deficiency.

## Getting started (local)

**Prerequisites:** Node.js 20.9+, Docker (for Postgres). Python 3.10+ is optional and only needed for the detector.

```bash
git clone https://github.com/Manoj-Dewda/Traffic-Violation-Detection-Notification-System.git
cd Traffic-Violation-Detection-Notification-System

npm install
cp .env.example .env.local          # then set SESSION_SECRET (openssl rand -base64 48); DEMO_MODE=true is preset

npm run db:up                       # Postgres 16 on localhost:54329
npm run db:migrate
npm run db:seed                     # demo data; prints camera API keys

npm run dev                         # http://localhost:3000
```

| Account | Email | Password |
|---|---|---|
| Officer | `officer@tvds.dev` | `Officer@123` |
| Admin | `admin@tvds.dev` | `Admin@123` |

### Send detections from the edge client

You can do this without a GPU or a video file:

```bash
cd detector
python -m venv .venv && source .venv/bin/activate
pip install -e . Pillow
export TVDS_API_URL=http://localhost:3000
export TVDS_CAMERA_KEY=<a key printed by db:seed>
tvds-edge heartbeat
tvds-edge simulate --count 10 --interval 3
```

To run real detection on a video, use `pip install -r requirements.txt` and then
`tvds-edge run --source traffic.mp4`. See [`detector/README.md`](detector/README.md)
for lane, stop-line and helmet-model configuration.

You can also click **Simulate detection** on any camera card in the dashboard. It
sends a synthetic event through exactly the same service as the API.

## Deploying to Vercel

1. **Import the repository** in Vercel. The framework is detected as Next.js, and the
   `vercel-build` script applies database migrations before every *production* build.
   Preview builds skip migrations, so an unmerged branch can't change the production schema.
2. **Add a database.** In *Storage*, add **Neon Postgres** from the Marketplace, which
   sets `DATABASE_URL`. Use the pooled connection string.
3. **Add Blob storage** (recommended). *Storage → Blob* sets `BLOB_READ_WRITE_TOKEN`.
   Evidence photos are stored there. Without it, uploaded photos are dropped in
   production, and since a challan is never auto-issued without evidence, every
   camera detection then goes to the officer review queue.
4. **Set environment variables:**

   | Variable | Required | Notes |
   |---|---|---|
   | `DATABASE_URL` | yes | Set by the Neon integration (pooled URL) |
   | `DATABASE_URL_UNPOOLED` | auto | Set by Neon; used for migrations |
   | `SESSION_SECRET` | yes | `openssl rand -base64 48` |
   | `APP_URL` | yes | e.g. `https://your-app.vercel.app` (used in SMS links) |
   | `CRON_SECRET` | yes | Any random string; Vercel Cron sends it automatically |
   | `DEMO_MODE` | for a demo | `true` shows the demo logins, enables the simulator and the mock payment gateway. Leave unset (`false`) for a real deployment |
   | `CHALLAN_LINK_SECRET` | no | Separate key for public challan links (falls back to `SESSION_SECRET`) |
   | `AUTO_CONFIRM_THRESHOLD` | no | Default `0.9` |
   | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` | no | Real SMS |
   | `RESEND_API_KEY`, `EMAIL_FROM` | no | Real email |

5. **Deploy**, then seed the demo data once from your machine:
   `DATABASE_URL="<neon url>" npm run db:seed`. The seeded accounts use public demo
   passwords, so only do this for a `DEMO_MODE=true` portfolio deployment.

The daily reminder job is declared in [`vercel.json`](vercel.json).

## API

All ingest endpoints take `Authorization: Bearer <camera API key>`.

| Method & path | Purpose |
|---|---|
| `POST /api/v1/ingest/violations` | Report a detection (`multipart/form-data`: `plate_number`, `violation_type`, `confidence`, `detected_at`, optional `vehicle_class`, `metadata` JSON, `image`). Returns `201` when created, or `200 {duplicate: true}` for a duplicate. |
| `POST /api/v1/ingest/heartbeat` | Device health (`fps`, `frames_processed`, `queue_size`, `version`) |
| `GET /api/v1/health` | Liveness + database latency + enabled integrations |
| `GET /api/v1/violations/export` | CSV export (officer session, same filters as the UI) |
| `GET /api/cron/challan-reminders` | Overdue reminders (Vercel Cron, `CRON_SECRET`) |

Violation types are `NO_HELMET`, `WRONG_SIDE`, `RED_LIGHT`, `TRIPLE_RIDING`, `OVERSPEEDING` and `NO_SEATBELT`.

```bash
curl -X POST "$APP_URL/api/v1/ingest/violations" \
  -H "Authorization: Bearer $TVDS_CAMERA_KEY" \
  -F plate_number=UP32AB1234 -F violation_type=RED_LIGHT \
  -F confidence=0.93 -F detected_at=$(date -u +%Y-%m-%dT%H:%M:%SZ) \
  -F image=@evidence.jpg
```

## Testing

```bash
npm run lint && npm run typecheck
npm test                 # Vitest unit tests: plates, fines, decision policy, templates, validation…
npm run test:e2e         # Playwright: auth, review workflow, citizen payment, API guards
cd detector && pytest    # 130 tests; no torch/ultralytics needed
```

CI runs all of the above on every push, against a real Postgres service container.

## Project structure

```
├── src/
│   ├── app/                    # Next.js routes
│   │   ├── dashboard/          # officer console (overview, review, violations, challans, vehicles, cameras…)
│   │   ├── challan/            # citizen portal
│   │   ├── login/
│   │   └── api/                # ingest, health, export, cron
│   ├── components/             # UI primitives + domain components
│   ├── db/schema.ts            # Drizzle schema (single source of truth)
│   ├── lib/
│   │   ├── auth/               # sessions, passwords, data access layer
│   │   ├── violations/         # fine catalog, decision policy, service layer
│   │   ├── notifications/      # templates, providers, dispatcher
│   │   └── queries/            # read models for pages
│   └── proxy.ts                # optimistic route protection
├── drizzle/                    # SQL migrations
├── scripts/                    # migrate + seed
├── tests/                      # unit (Vitest) + e2e (Playwright)
└── detector/                   # Python edge service (see its README)
```

## Roadmap

- Dedicated licence-plate detector ahead of OCR, plus BH-series support at the edge
- Detectors for triple riding, seatbelt and speed (from track displacement + calibration)
- Payment gateway integration (Razorpay / PayGov) with signed webhooks. The citizen
  "Pay" button is a mock gateway that only works when `DEMO_MODE=true`.
- Shared rate-limit store (Redis/Upstash) for multi-region deployments

## Authors

Pawan Kushwah · Manoj Dewda · Ravi Rajput · Rashita K · Neeraj Parmar
