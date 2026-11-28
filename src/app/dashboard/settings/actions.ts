"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { userRole, users } from "@/db/schema";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/dal";
import { hashPassword } from "@/lib/auth/password";

export interface UserFormState {
  error?: string;
  ok?: string;
}

const createSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.email().max(254).transform((e) => e.toLowerCase()),
  role: z.enum(userRole.enumValues),
  password: z
    .string()
    .min(10, "Password must be at least 10 characters")
    .max(200)
    .regex(/[A-Z]/, "Include an uppercase letter")
    .regex(/[0-9]/, "Include a number"),
});

export async function createUserAction(_prev: UserFormState, formData: FormData): Promise<UserFormState> {
  const admin = await requireAdmin();
  const parsed = createSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  const exists = await db.query.users.findFirst({ where: eq(users.email, parsed.data.email), columns: { id: true } });
  if (exists) return { error: "A user with this email already exists" };

  const [user] = await db
    .insert(users)
    .values({ name: parsed.data.name, email: parsed.data.email, role: parsed.data.role, passwordHash: await hashPassword(parsed.data.password) })
    .returning({ id: users.id });
  await audit({ actorId: admin.id, actorLabel: admin.name, action: "user.created", entityType: "user", entityId: user.id, details: { email: parsed.data.email, role: parsed.data.role } });
  revalidatePath("/dashboard/settings");
  return { ok: `${parsed.data.name} can now sign in.` };
}

export async function toggleUserAction(formData: FormData) {
  const admin = await requireAdmin();
  const id = z.uuid().safeParse(formData.get("userId"));
  if (!id.success || id.data === admin.id) return; // admins cannot lock themselves out
  const user = await db.query.users.findFirst({ where: eq(users.id, id.data), columns: { active: true, email: true } });
  if (!user) return;
  await db.update(users).set({ active: !user.active }).where(eq(users.id, id.data));
  await audit({ actorId: admin.id, actorLabel: admin.name, action: user.active ? "user.deactivated" : "user.activated", entityType: "user", entityId: id.data, details: { email: user.email } });
  revalidatePath("/dashboard/settings");
}
