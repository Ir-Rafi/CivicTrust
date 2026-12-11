import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { audit } from "@/lib/audit";
import { authClient, loadStaff } from "@/lib/auth/server";
import { STAFF_HOME } from "@/lib/auth/permissions";
import { COOKIE_MAX_AGE, isRole, ROLE_COOKIE } from "@/lib/roles";

// Not a server action: only code that has just authenticated the user with Supabase may call it
// (password sign-in, the Google callback). The browser cannot invoke it directly.

export type SignInState = { error: "invalid" | "not_staff" | "rate_limited" | "not_configured" | "google" | "generic" } | null;

/**
 * After Supabase has authenticated a user (password or Google): admit only an active staff
 * account, record the sign-in and open the account's screen. Anyone else is signed out again.
 */
export async function admitStaff(userId: string, method: "password" | "google"): Promise<SignInState> {
  const staff = await loadStaff(userId);
  if (!staff) {
    // A valid Supabase user without an active staff_accounts row gets no session.
    await (await authClient()).auth.signOut();
    return { error: "not_staff" };
  }
  await audit({
    actorRole: staff.role,
    actorName: staff.name,
    action: "staff_signed_in",
    entity: "staff_account",
    payload: { method, organisation: staff.contractorId ? { contractorId: staff.contractorId } : staff.ngoId ? { ngoId: staff.ngoId } : null },
  });
  // The header's role tabs follow the account's role (admin has its own screen, not a tab).
  if (isRole(staff.role)) (await cookies()).set(ROLE_COOKIE, staff.role, { path: "/", sameSite: "lax", maxAge: COOKIE_MAX_AGE });
  redirect(STAFF_HOME[staff.role]);
}

/** After a citizen's Google sign-in: any account may report as a citizen. */
export async function admitCitizen(): Promise<never> {
  (await cookies()).set(ROLE_COOKIE, "citizen", { path: "/", sameSite: "lax", maxAge: COOKIE_MAX_AGE });
  redirect("/citizen");
}
