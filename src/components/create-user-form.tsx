"use client";

import { LoaderCircle, UserPlus } from "lucide-react";
import { useActionState } from "react";
import { createUserAction, type UserFormState } from "@/app/dashboard/settings/actions";
import { Button } from "./ui/button";
import { Field, FormMessage, Input, Select } from "./ui/form";

export function CreateUserForm() {
  const [state, action, pending] = useActionState<UserFormState, FormData>(createUserAction, {});
  return (
    <form action={action} className="space-y-3">
      {state.error && <FormMessage tone="error">{state.error}</FormMessage>}
      {state.ok && <FormMessage tone="success">{state.ok}</FormMessage>}
      <Field label="Full name" htmlFor="u-name">
        <Input id="u-name" name="name" required placeholder="SI Anil Kumar" />
      </Field>
      <Field label="Email" htmlFor="u-email">
        <Input id="u-email" name="email" type="email" required />
      </Field>
      <Field label="Role" htmlFor="u-role">
        <Select id="u-role" name="role" defaultValue="OFFICER">
          <option value="OFFICER">Officer: review & challans</option>
          <option value="ADMIN">Admin: also cameras & users</option>
        </Select>
      </Field>
      <Field label="Temporary password" htmlFor="u-password" hint="10+ characters with an uppercase letter and a number">
        <Input id="u-password" name="password" type="password" required minLength={10} autoComplete="new-password" />
      </Field>
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? <LoaderCircle className="animate-spin" /> : <UserPlus />} Create user
      </Button>
    </form>
  );
}
