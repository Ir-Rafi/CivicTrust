"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { audit } from "@/lib/audit";
import { authClient, getStaff } from "@/lib/auth/server";
import { authConfigured } from "@/lib/env";
import { COOKIE_MAX_AGE, ROLE_COOKIE } from "@/lib/roles";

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
