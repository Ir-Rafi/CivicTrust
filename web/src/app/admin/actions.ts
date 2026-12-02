"use server";

import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import { addOrganisation, createStaffAccount, resetStaffPassword, setOrganisationActive, updateStaffAccount, type Actor } from "@/lib/admin";
import { requireStaff } from "@/lib/auth/server";
import { expireTags, TAGS } from "@/lib/cache-tags";

export type AdminResult = { ok: true } | { ok: false; error: string } | null;

/** Every admin action needs a signed-in admin; the audit log records that admin's name. */
async function asAdmin(fn: (actor: Actor) => Promise<unknown>): Promise<AdminResult> {
  try {
    const admin = await requireStaff("admin");
    await fn({ role: "admin", name: admin.name, userId: admin.userId });
    expireTags(TAGS.assignees, TAGS.audit);
    revalidatePath("/admin");
    return { ok: true };
  } catch (e) {
    if (e instanceof ZodError) return { ok: false, error: e.issues[0]?.message ?? "Invalid input." };
    console.error("admin action failed", e instanceof Error ? e.message : e);
    return { ok: false, error: e instanceof Error ? e.message : "Something went wrong." };
  }
}

const text = (f: FormData, k: string) => {
  const v = f.get(k);
  return typeof v === "string" && v.trim() !== "" ? v.trim() : undefined;
};

export async function adminCreateStaff(_prev: AdminResult, f: FormData): Promise<AdminResult> {
  return asAdmin((actor) =>
    createStaffAccount(
      {
        email: text(f, "email"),
        name: text(f, "name"),
        role: text(f, "role"),
        orgId: text(f, "orgId"),
        // Passwords are not trimmed; an empty field means "no password" (e.g. a Google account).
        password: f.get("password") || undefined,
      },
      actor,
    ),
  );
}

export async function adminUpdateStaff(_prev: AdminResult, f: FormData): Promise<AdminResult> {
  return asAdmin((actor) =>
    updateStaffAccount(
      {
        userId: text(f, "userId"),
        name: text(f, "name"),
        role: text(f, "role"),
        orgId: text(f, "orgId"),
        active: f.get("active") === "on",
      },
      actor,
    ),
  );
}

export async function adminResetPassword(_prev: AdminResult, f: FormData): Promise<AdminResult> {
  return asAdmin((actor) => resetStaffPassword({ userId: text(f, "userId"), password: f.get("password") }, actor));
}

export async function adminAddOrganisation(_prev: AdminResult, f: FormData): Promise<AdminResult> {
  return asAdmin((actor) => addOrganisation({ type: text(f, "type"), name: text(f, "name"), detail: text(f, "detail") }, actor));
}

export async function adminSetOrganisationActive(_prev: AdminResult, f: FormData): Promise<AdminResult> {
  return asAdmin((actor) =>
    setOrganisationActive({ type: text(f, "type"), id: Number(text(f, "id")), active: f.get("active") === "true" }, actor),
  );
}
