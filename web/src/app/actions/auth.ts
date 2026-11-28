"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { admitStaff, type SignInState } from "@/lib/auth/admit";
import { audit } from "@/lib/audit";
import { authClient, getStaff } from "@/lib/auth/server";
import { authConfigured, googleSignInEnabled } from "@/lib/env";
import { COOKIE_MAX_AGE, ROLE_COOKIE } from "@/lib/roles";

export type { SignInState };

const credentialsSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(200),
});

/** Signs in with Supabase Auth, then admits only active staff accounts. */
async function signInStaff(email: string, password: string): Promise<SignInState> {
  const supabase = await authClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user) {
    if (error?.status === 429) return { error: "rate_limited" };
    if (error && error.status !== 400) console.error("staff sign-in failed", error.status, error.code);
    return { error: error && error.status !== 400 ? "generic" : "invalid" };
  }
  return admitStaff(data.user.id, "password");
}

export async function signIn(_prev: SignInState, formData: FormData): Promise<SignInState> {
  if (!authConfigured()) return { error: "not_configured" };
  const parsed = credentialsSchema.safeParse({ email: formData.get("email"), password: formData.get("password") });
  if (!parsed.success) return { error: "invalid" };
  return signInStaff(parsed.data.email.toLowerCase(), parsed.data.password);
}

/**
 * Starts Google sign-in. Supabase sends the user to Google and back to /auth/callback. A citizen
 * sign-in ("as" = citizen) admits any Google account as a citizen; a staff sign-in admits only
 * an email that has an active staff account.
 */
export async function signInWithGoogle(_prev: SignInState, formData: FormData): Promise<SignInState> {
  if (!googleSignInEnabled()) return { error: "not_configured" };
  const as = formData.get("as") === "citizen" ? "citizen" : "staff";
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? "https";
  if (!host) return { error: "generic" };
  const supabase = await authClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${proto}://${host}/auth/callback?as=${as}`, queryParams: { prompt: "select_account" } },
  });
  if (error || !data.url) {
    console.error("Google sign-in could not start", error?.status, error?.code);
    return { error: "google" };
  }
  redirect(data.url);
}

export async function signOut() {
  if (authConfigured()) {
    const staff = await getStaff();
    const supabase = await authClient();
    await supabase.auth.signOut();
    if (staff) {
      await audit({ actorRole: staff.role, actorName: staff.name, action: "staff_signed_out", entity: "staff_account" });
    }
  }
  (await cookies()).set(ROLE_COOKIE, "public", { path: "/", sameSite: "lax", maxAge: COOKIE_MAX_AGE });
  redirect("/");
}
