/**
 * Applies pending SQL migrations from ./drizzle. Runs during Vercel production
 * builds (see the `vercel-build` script) so schema changes ship with the code.
 *
 * - Preview builds are skipped unless MIGRATE_ON_PREVIEW=true, so an unmerged
 *   branch can never alter the production schema. (Give previews their own
 *   Neon branch if you want them migrated.)
 * - Uses the direct connection (DATABASE_URL_UNPOOLED, set by the Neon
 *   integration) when available, since DDL through a transaction-mode pooler
 *   is unreliable.
 */
import { config } from "dotenv";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

config({ path: [".env.local", ".env"], quiet: true });

async function main() {
  const vercelEnv = process.env.VERCEL_ENV;
  if (vercelEnv && vercelEnv !== "production" && process.env.MIGRATE_ON_PREVIEW !== "true") {
    console.log(`Skipping migrations for VERCEL_ENV=${vercelEnv}.`);
    return;
  }
  const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL is not set; cannot run migrations.");
    process.exit(1);
  }
  const client = postgres(url, { max: 1, prepare: false, onnotice: () => {} });
  const started = Date.now();
  await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
  await client.end();
  console.log(`Migrations applied in ${Date.now() - started}ms`);
}

main().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
