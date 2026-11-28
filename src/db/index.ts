import "server-only";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { env } from "@/lib/env";
import * as schema from "./schema";

declare global {
  var __pgClient: ReturnType<typeof postgres> | undefined;
}

// Reuse the connection across hot reloads in development and across
// invocations of a warm serverless function in production.
const client =
  globalThis.__pgClient ??
  postgres(env.DATABASE_URL, {
    // Each serverless instance holds its own small pool; point DATABASE_URL at a
    // pooled endpoint (e.g. Neon "-pooler" host) so scale-out can't exhaust Postgres.
    max: process.env.NODE_ENV === "production" ? 3 : 10,
    idle_timeout: 20,
    // Required for transaction-mode poolers such as Neon / Supabase pgbouncer.
    prepare: false,
  });

globalThis.__pgClient = client;

export const db = drizzle(client, { schema });
export type DB = typeof db;
export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
export { schema };
