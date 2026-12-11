import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { cache } from "react";
import { authConfigured, authEnv } from "@/lib/env";
import { db } from "@/lib/supabase/server";
import { staffFromRow, type StaffAccount, type StaffRole, type StaffRow, type UserAccount } from "./permissions";

/**
 * Supabase Auth client for the current request, with the session kept in HTTP-only cookies.
 * Used only for sign-in, sign-out and verifying the session. Data access stays on db().
 */
export async function authClient() {
  const env = authEnv();
  const store = await cookies();
  return createServerClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
    cookieOptions: { httpOnly: true, secure: process.env.NODE_ENV === "production" },
    cookies: {
      getAll: () => store.getAll(),
      setAll: (cookiesToSet) => {
        try {
          for (const { name, value, options } of cookiesToSet) store.set(name, value, options);
        } catch {
          // Server Components cannot set cookies; src/proxy.ts refreshes the session instead.
        }
      },
    },
  });
}

/** Supabase stores the session as sb-<project>-auth-token (possibly split into .0, .1 chunks). */
export function hasAuthCookie(names: string[]): boolean {
  return names.some((n) => n.startsWith("sb-") && n.includes("-auth-token"));
}

// The organisation's state and name come along in the same query, so staff of a deactivated
// contractor or NGO lose access immediately and the header/crew screens need no second DB hop.
const STAFF_COLUMNS =
  "user_id, role, display_name, contractor_id, ngo_id, active, contractor:contractors(active, name, company), ngo:ngos(active, name)";

type StaffRowWithOrg = StaffRow & {
  contractor?: { active: boolean; name?: string | null; company?: string | null } | null;
  ngo?: { active: boolean; name?: string | null } | null;
};

const loadStaffRow = cache(async (userId: string): Promise<StaffRowWithOrg | null> => {
  const { data, error } = await db().from("staff_accounts").select(STAFF_COLUMNS).eq("user_id", userId).maybeSingle();
  if (error) throw new Error(`load staff account: ${error.message}`);
  return data as StaffRowWithOrg | null;
});

/** The active staff account of an auth user, or null. */
export async function loadStaff(userId: string): Promise<StaffAccount | null> {
  return staffFromRow(await loadStaffRow(userId));
}

/** A display name from the verified token: the Google profile name, else the email's name part. */
export function displayName(claims: { email?: unknown; user_metadata?: unknown }): string {
  const meta = (claims.user_metadata ?? {}) as Record<string, unknown>;
  for (const key of ["full_name", "name"]) {
    const value = meta[key];
    if (typeof value === "string" && value.trim().length >= 2) return value.trim().slice(0, 80);
  }
  const email = typeof claims.email === "string" ? claims.email : "";
  return email.split("@")[0] || "Citizen";
}

/**
 * The signed-in user for this request (citizen or staff), once per request. The JWT is verified
 * with getClaims(), never getSession(), which trusts the cookie without checking it.
 */
export const getAccount = cache(async (): Promise<UserAccount | null> => {
  if (!authConfigured()) return null;
  const store = await cookies();
  if (!hasAuthCookie(store.getAll().map((c) => c.name))) return null;
  // supabase-js reads Date.now() while loading the session. Cookie-derived work can still be
  // prerendered into the session's App Shell (Partial Prefetching), so verifying the token waits
  // for the real request. Signed-out visitors return above and keep a prefetchable shell.
  await connection();
  const supabase = await authClient();
  const { data, error } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (error || !claims || typeof claims.sub !== "string") return null;
  return { userId: claims.sub, email: typeof claims.email === "string" ? claims.email : null, name: displayName(claims) };
});

/**
 * The signed-in staff account for this request. The role is read from staff_accounts on every
 * request, so a deactivated account loses access at once.
 */
export const getStaff = cache(async (): Promise<StaffAccount | null> => {
  const account = await getAccount();
  return account ? loadStaff(account.userId) : null;
});

/** The contractor or NGO a crew account belongs to, for display only (null for other roles). */
export const getStaffOrganisation = cache(async (): Promise<string | null> => {
  const account = await getAccount();
  if (!account) return null;
  const row = await loadStaffRow(account.userId);
  const staff = staffFromRow(row);
  if (!staff || !row) return null;
  if (staff.contractorId && row.contractor?.name) {
    return row.contractor.company ? `${row.contractor.name} (${row.contractor.company})` : row.contractor.name;
  }
  if (staff.ngoId && row.ngo?.name) return row.ngo.name;
  return null;
});

/** The signed-in user (any account), or an error for the action. */
export async function requireAccount(): Promise<UserAccount> {
  const account = await getAccount();
  if (!account) throw new Error("Sign in to do this.");
  return account;
}

const ROLE_REQUIRED: Record<StaffRole, string> = {
  officer: "Sign in as a ward officer to do this.",
  contractor: "Sign in as a contractor to do this.",
  ngo: "Sign in as an NGO or volunteer group to do this.",
  admin: "Sign in as an admin to do this.",
};

/** The signed-in account if it has one of the roles; otherwise an error for the action. */
export async function requireStaff<R extends StaffRole>(...roles: R[]): Promise<StaffAccount & { role: R }> {
  const staff = await getStaff();
  if (!staff || !(roles as StaffRole[]).includes(staff.role)) throw new Error(ROLE_REQUIRED[roles[0]]);
  return staff as StaffAccount & { role: R };
}
