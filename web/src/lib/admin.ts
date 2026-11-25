import "server-only";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { STAFF_ROLES, type StaffRole } from "@/lib/auth/permissions";
import { db } from "@/lib/supabase/server";

// Staff accounts and organisations, managed by an admin in the app (and by `pnpm staff` for the
// first admin). Every change is written to the audit log with the admin's name.

export type Actor = { role: "admin" | "system"; name: string; userId?: string };

export const MIN_PASSWORD = 12;

export type StaffListItem = {
  userId: string;
  email: string;
  name: string;
  role: StaffRole;
  contractorId: number | null;
  ngoId: number | null;
  active: boolean;
  createdAt: string;
};

export type Organisation = { id: number; name: string; detail: string | null; active: boolean };

/** All auth users' emails by id (paged; the user list of a city is small). */
async function emailsById(): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  for (let page = 1; page < 50; page++) {
    const { data, error } = await db().auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`list users: ${error.message}`);
    for (const u of data.users) if (u.email) map.set(u.id, u.email);
    if (data.users.length < 200) break;
  }
  return map;
}

export async function findUserIdByEmail(email: string): Promise<string | null> {
  const target = email.trim().toLowerCase();
  for (const [id, e] of await emailsById()) if (e.toLowerCase() === target) return id;
  return null;
}

export async function listStaffAccounts(): Promise<StaffListItem[]> {
  const [{ data, error }, emails] = await Promise.all([
    db().from("staff_accounts").select("user_id, role, display_name, contractor_id, ngo_id, active, created_at").order("created_at"),
    emailsById(),
  ]);
  if (error) throw new Error(`list staff accounts: ${error.message}`);
  return (data ?? []).map((r) => ({
    userId: r.user_id as string,
    email: emails.get(r.user_id as string) ?? "",
    name: r.display_name as string,
    role: r.role as StaffRole,
    contractorId: r.contractor_id as number | null,
    ngoId: r.ngo_id as number | null,
    active: r.active as boolean,
    createdAt: r.created_at as string,
  }));
}

export async function listOrganisations(): Promise<{ contractors: Organisation[]; ngos: Organisation[] }> {
  const [contractors, ngos] = await Promise.all([
    db().from("contractors").select("id, name, company, active").order("name"),
    db().from("ngos").select("id, name, contact, active").order("name"),
  ]);
  if (contractors.error || ngos.error) throw new Error(`list organisations: ${(contractors.error ?? ngos.error)?.message}`);
  return {
    contractors: (contractors.data ?? []).map((c) => ({ id: c.id, name: c.name, detail: c.company, active: c.active })),
    ngos: (ngos.data ?? []).map((n) => ({ id: n.id, name: n.name, detail: n.contact, active: n.active })),
  };
}

const roleSchema = z.enum(STAFF_ROLES);

export const staffInputSchema = z
  .object({
    email: z.email().max(254).transform((e) => e.trim().toLowerCase()),
    name: z.string().trim().min(2).max(80),
    role: roleSchema,
    orgId: z.coerce.number().int().positive().optional(),
    password: z.string().max(200).optional(),
  })
  .refine((v) => (v.role === "contractor" || v.role === "ngo" ? !!v.orgId : true), { message: "Choose the organisation for this account.", path: ["orgId"] })
  .refine((v) => !v.password || v.password.length >= MIN_PASSWORD, { message: `The password must be at least ${MIN_PASSWORD} characters.`, path: ["password"] });

async function assertActiveOrg(role: StaffRole, orgId: number | undefined) {
  if (role !== "contractor" && role !== "ngo") return;
  const { data, error } = await db().from(role === "contractor" ? "contractors" : "ngos").select("id, active").eq("id", orgId!).maybeSingle();
  if (error) throw new Error(`check organisation: ${error.message}`);
  if (!data) throw new Error("That organisation does not exist.");
  if (!data.active) throw new Error("That organisation is inactive.");
}

function orgColumns(role: StaffRole, orgId: number | undefined) {
  return {
    contractor_id: role === "contractor" ? (orgId ?? null) : null,
    ngo_id: role === "ngo" ? (orgId ?? null) : null,
  };
}

/**
 * Gives an email a staff role. An existing account (e.g. someone who already signed in with
 * Google) is linked as it is; a new email needs a password and gets a confirmed account.
 */
export async function createStaffAccount(input: unknown, actor: Actor) {
  const v = staffInputSchema.parse(input);
  await assertActiveOrg(v.role, v.orgId);
  let userId = await findUserIdByEmail(v.email);
  const linkedExisting = !!userId;
  if (userId) {
    const { data: existing } = await db().from("staff_accounts").select("user_id").eq("user_id", userId).maybeSingle();
    if (existing) throw new Error("This email already has a staff account. Edit it in the list instead.");
    if (v.password) {
      const { error } = await db().auth.admin.updateUserById(userId, { password: v.password });
      if (error) throw new Error(`set password: ${error.message}`);
    }
  } else {
    if (!v.password) throw new Error(`New accounts need a password of at least ${MIN_PASSWORD} characters (or the person signs in with Google first).`);
    const { data, error } = await db().auth.admin.createUser({ email: v.email, password: v.password, email_confirm: true });
    if (error || !data.user) throw new Error(`create account: ${error?.message ?? "no user returned"}`);
    userId = data.user.id;
  }
  const { error } = await db()
    .from("staff_accounts")
    .insert({ user_id: userId, role: v.role, display_name: v.name, ...orgColumns(v.role, v.orgId), active: true });
  if (error) throw new Error(`save staff account: ${error.message}`);
  await audit({
    actorRole: actor.role,
    actorName: actor.name,
    action: "staff_account_created",
    entity: "staff_account",
    payload: { role: v.role, name: v.name, organisation: v.orgId ?? null, linkedExistingAccount: linkedExisting },
  });
  return { userId };
}

export const staffUpdateSchema = z
  .object({
    userId: z.uuid(),
    name: z.string().trim().min(2).max(80),
    role: roleSchema,
    orgId: z.coerce.number().int().positive().optional(),
    active: z.boolean(),
  })
  .refine((v) => (v.role === "contractor" || v.role === "ngo" ? !!v.orgId : true), { message: "Choose the organisation for this account.", path: ["orgId"] });

async function activeAdminCount(): Promise<number> {
  const { count, error } = await db().from("staff_accounts").select("user_id", { count: "exact", head: true }).eq("role", "admin").eq("active", true);
  if (error) throw new Error(`count admins: ${error.message}`);
  return count ?? 0;
}

/** Changes a staff account's name, role, organisation or active state. */
export async function updateStaffAccount(input: unknown, actor: Actor) {
  const v = staffUpdateSchema.parse(input);
  const { data: current, error: loadError } = await db().from("staff_accounts").select("role, active, display_name").eq("user_id", v.userId).maybeSingle();
  if (loadError) throw new Error(`load staff account: ${loadError.message}`);
  if (!current) throw new Error("Staff account not found.");
  const losesAdmin = current.role === "admin" && current.active && (v.role !== "admin" || !v.active);
  if (losesAdmin && actor.userId === v.userId) throw new Error("You cannot remove your own admin access.");
  if (losesAdmin && (await activeAdminCount()) <= 1) throw new Error("Keep at least one active admin.");
  if (v.active) await assertActiveOrg(v.role, v.orgId);
  const { error } = await db()
    .from("staff_accounts")
    .update({ role: v.role, display_name: v.name, ...orgColumns(v.role, v.orgId), active: v.active })
    .eq("user_id", v.userId);
  if (error) throw new Error(`update staff account: ${error.message}`);
  await audit({
    actorRole: actor.role,
    actorName: actor.name,
    action: "staff_account_updated",
    entity: "staff_account",
    payload: { name: v.name, role: v.role, organisation: v.orgId ?? null, active: v.active, previous: { role: current.role, active: current.active, name: current.display_name } },
  });
}

/** Sets a new password for a staff account (shared with the person privately). */
export async function resetStaffPassword(input: unknown, actor: Actor) {
  const v = z.object({ userId: z.uuid(), password: z.string().min(MIN_PASSWORD).max(200) }).parse(input);
  const { data: row } = await db().from("staff_accounts").select("display_name").eq("user_id", v.userId).maybeSingle();
  if (!row) throw new Error("Staff account not found.");
  const { error } = await db().auth.admin.updateUserById(v.userId, { password: v.password });
  if (error) throw new Error(`reset password: ${error.message}`);
  await audit({ actorRole: actor.role, actorName: actor.name, action: "staff_password_reset", entity: "staff_account", payload: { name: row.display_name } });
}

export const organisationSchema = z.object({
  type: z.enum(["contractor", "ngo"]),
  name: z.string().trim().min(2).max(120),
  detail: z.string().trim().max(200).optional(),
});

/** Registers a contractor (detail = legal company name) or an NGO (detail = contact). */
export async function addOrganisation(input: unknown, actor: Actor) {
  const v = organisationSchema.parse(input);
  const detail = v.detail || null;
  const insert =
    v.type === "contractor" ? db().from("contractors").insert({ name: v.name, company: detail }) : db().from("ngos").insert({ name: v.name, contact: detail });
  const { data, error } = await insert.select("id").single();
  if (error || !data) throw new Error(`add organisation: ${error?.message ?? "no row returned"}`);
  await audit({ actorRole: actor.role, actorName: actor.name, action: "organisation_added", entity: v.type === "contractor" ? "contractors" : "ngos", entityId: data.id as number, payload: { name: v.name } });
  return { id: data.id as number };
}

/** Activates or deactivates an organisation. Its staff accounts stop working while it is inactive. */
export async function setOrganisationActive(input: unknown, actor: Actor) {
  const v = z.object({ type: z.enum(["contractor", "ngo"]), id: z.number().int().positive(), active: z.boolean() }).parse(input);
  const table = v.type === "contractor" ? "contractors" : "ngos";
  const { data, error } = await db().from(table).update({ active: v.active }).eq("id", v.id).select("name").maybeSingle();
  if (error) throw new Error(`update organisation: ${error.message}`);
  if (!data) throw new Error("Organisation not found.");
  await audit({ actorRole: actor.role, actorName: actor.name, action: "organisation_updated", entity: table, entityId: v.id, payload: { name: data.name, active: v.active } });
}
