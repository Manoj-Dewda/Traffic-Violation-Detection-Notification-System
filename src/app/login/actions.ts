"use server";

import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import { audit } from "@/lib/audit";
import { verifyPassword } from "@/lib/auth/password";
import { createSession, deleteSession } from "@/lib/auth/session";
import { clientIp } from "@/lib/rate-limit";
import { clearLimit, consumeLimit, peekLimit } from "@/lib/rate-limit-store";

export interface LoginState {
  error?: string;
  email?: string;
}

const schema = z.object({
  email: z.email().max(254).transform((e) => e.toLowerCase()),
  password: z.string().min(1).max(200),
  next: z.string().optional(),
});

// A valid bcrypt hash used to keep response time constant for unknown emails.
const DUMMY_HASH = "$2b$12$NelE7WlYXDiRBjwRQ3ZVoOu3pYA4nHWNXMJewGPXDFukDgxmADCBW";

const MAX_FAILED_ATTEMPTS = 8;
const LOCKOUT_WINDOW_MS = 15 * 60_000;

function safeNext(next: string | undefined): string {
  return next && next.startsWith("/dashboard") && !next.startsWith("//") ? next : "/dashboard";
}

export async function login(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Enter a valid email and password." };
  const { email, password, next } = parsed.data;

  const ip = clientIp(await headers());
  // Only failed attempts count toward the lockout; a successful login clears it.
  const limitKey = `login:${ip}:${email}`;
  const limit = await peekLimit(limitKey, MAX_FAILED_ATTEMPTS);
  if (!limit.ok) {
    return { error: `Too many attempts. Try again in ${Math.ceil(limit.retryAfterSeconds / 60)} min.`, email };
  }

  const user = await db.query.users.findFirst({ where: eq(users.email, email) });
  const valid = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !valid || !user.active) {
    await consumeLimit(limitKey, MAX_FAILED_ATTEMPTS, LOCKOUT_WINDOW_MS);
    return { error: "Invalid email or password.", email };
  }

  await clearLimit(limitKey);
  await createSession({ userId: user.id, role: user.role, name: user.name });
  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));
  await audit({ actorId: user.id, actorLabel: user.name, action: "auth.login", entityType: "user", entityId: user.id, details: { ip } });

  redirect(safeNext(next));
}

export async function logout() {
  await deleteSession();
  redirect("/login");
}
