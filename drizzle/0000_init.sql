CREATE TYPE "public"."camera_status" AS ENUM('ACTIVE', 'MAINTENANCE', 'DISABLED');--> statement-breakpoint
CREATE TYPE "public"."challan_status" AS ENUM('UNPAID', 'PAID', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."notification_channel" AS ENUM('SMS', 'EMAIL');--> statement-breakpoint
CREATE TYPE "public"."notification_recipient" AS ENUM('VIOLATOR', 'AUTHORITY');--> statement-breakpoint
CREATE TYPE "public"."notification_status" AS ENUM('SENT', 'FAILED', 'SIMULATED');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('ADMIN', 'OFFICER');--> statement-breakpoint
CREATE TYPE "public"."vehicle_class" AS ENUM('CAR', 'MOTORCYCLE', 'BUS', 'TRUCK', 'AUTO_RICKSHAW');--> statement-breakpoint
CREATE TYPE "public"."violation_status" AS ENUM('PENDING_REVIEW', 'CONFIRMED', 'REJECTED');--> statement-breakpoint
CREATE TYPE "public"."violation_type" AS ENUM('NO_HELMET', 'WRONG_SIDE', 'RED_LIGHT', 'TRIPLE_RIDING', 'OVERSPEEDING', 'NO_SEATBELT');--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_id" uuid,
	"actor_label" varchar(80) NOT NULL,
	"action" varchar(64) NOT NULL,
	"entity_type" varchar(32) NOT NULL,
	"entity_id" varchar(64),
	"details" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "authorities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(160) NOT NULL,
	"zone" varchar(80) NOT NULL,
	"phone" varchar(20) NOT NULL,
	"email" varchar(254) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cameras" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(32) NOT NULL,
	"name" varchar(160) NOT NULL,
	"location_name" varchar(120) NOT NULL,
	"latitude" double precision,
	"longitude" double precision,
	"speed_limit_kmph" integer,
	"status" "camera_status" DEFAULT 'ACTIVE' NOT NULL,
	"authority_id" uuid,
	"api_key_hash" varchar(64) NOT NULL,
	"api_key_prefix" varchar(24) NOT NULL,
	"last_seen_at" timestamp with time zone,
	"last_heartbeat" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cameras_code_unique" UNIQUE("code"),
	CONSTRAINT "cameras_api_key_hash_unique" UNIQUE("api_key_hash")
);
--> statement-breakpoint
CREATE TABLE "challans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"challan_number" varchar(32) NOT NULL,
	"violation_id" uuid NOT NULL,
	"vehicle_id" uuid NOT NULL,
	"amount" integer NOT NULL,
	"status" "challan_status" DEFAULT 'UNPAID' NOT NULL,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"due_date" timestamp with time zone NOT NULL,
	"paid_at" timestamp with time zone,
	"payment_reference" varchar(64),
	"last_reminder_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "challans_challan_number_unique" UNIQUE("challan_number"),
	CONSTRAINT "challans_violation_id_unique" UNIQUE("violation_id")
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"violation_id" uuid,
	"challan_id" uuid,
	"channel" "notification_channel" NOT NULL,
	"recipient_type" "notification_recipient" NOT NULL,
	"recipient" varchar(254) NOT NULL,
	"subject" varchar(200),
	"body" text NOT NULL,
	"status" "notification_status" NOT NULL,
	"provider_message_id" varchar(120),
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sequences" (
	"name" varchar(40) PRIMARY KEY NOT NULL,
	"value" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(120) NOT NULL,
	"email" varchar(254) NOT NULL,
	"password_hash" text NOT NULL,
	"role" "user_role" DEFAULT 'OFFICER' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "vehicles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"plate_number" varchar(16) NOT NULL,
	"vehicle_class" "vehicle_class" NOT NULL,
	"make" varchar(80),
	"model" varchar(80),
	"color" varchar(40),
	"owner_name" varchar(120) NOT NULL,
	"owner_phone" varchar(20) NOT NULL,
	"owner_email" varchar(254),
	"address" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "violations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference" varchar(24) NOT NULL,
	"plate_number" varchar(16) NOT NULL,
	"vehicle_id" uuid,
	"camera_id" uuid NOT NULL,
	"type" "violation_type" NOT NULL,
	"confidence" real NOT NULL,
	"vehicle_class" "vehicle_class",
	"detected_at" timestamp with time zone NOT NULL,
	"image_url" text,
	"metadata" jsonb,
	"status" "violation_status" DEFAULT 'PENDING_REVIEW' NOT NULL,
	"auto_confirmed" boolean DEFAULT false NOT NULL,
	"reviewed_by_id" uuid,
	"reviewed_at" timestamp with time zone,
	"review_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "violations_reference_unique" UNIQUE("reference")
);
--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cameras" ADD CONSTRAINT "cameras_authority_id_authorities_id_fk" FOREIGN KEY ("authority_id") REFERENCES "public"."authorities"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "challans" ADD CONSTRAINT "challans_violation_id_violations_id_fk" FOREIGN KEY ("violation_id") REFERENCES "public"."violations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "challans" ADD CONSTRAINT "challans_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_violation_id_violations_id_fk" FOREIGN KEY ("violation_id") REFERENCES "public"."violations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_challan_id_challans_id_fk" FOREIGN KEY ("challan_id") REFERENCES "public"."challans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "violations" ADD CONSTRAINT "violations_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "violations" ADD CONSTRAINT "violations_camera_id_cameras_id_fk" FOREIGN KEY ("camera_id") REFERENCES "public"."cameras"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "violations" ADD CONSTRAINT "violations_reviewed_by_id_users_id_fk" FOREIGN KEY ("reviewed_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_created_idx" ON "audit_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "cameras_authority_idx" ON "cameras" USING btree ("authority_id");--> statement-breakpoint
CREATE INDEX "challans_status_idx" ON "challans" USING btree ("status");--> statement-breakpoint
CREATE INDEX "challans_vehicle_idx" ON "challans" USING btree ("vehicle_id");--> statement-breakpoint
CREATE INDEX "notifications_created_idx" ON "notifications" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "vehicles_plate_idx" ON "vehicles" USING btree ("plate_number");--> statement-breakpoint
CREATE INDEX "violations_status_idx" ON "violations" USING btree ("status");--> statement-breakpoint
CREATE INDEX "violations_detected_at_idx" ON "violations" USING btree ("detected_at");--> statement-breakpoint
CREATE INDEX "violations_plate_idx" ON "violations" USING btree ("plate_number");--> statement-breakpoint
CREATE INDEX "violations_camera_idx" ON "violations" USING btree ("camera_id");--> statement-breakpoint
CREATE INDEX "violations_dedup_idx" ON "violations" USING btree ("plate_number","type","camera_id","detected_at");