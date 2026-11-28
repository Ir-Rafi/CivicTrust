import "server-only";
import { cookies } from "next/headers";
import { getAccount, getStaff } from "@/lib/auth/server";
import { effectiveRole, type StaffAccount, type UserAccount } from "@/lib/auth/permissions";
import { isLang, type Lang } from "@/lib/i18n";
import { isRole, ROLE_COOKIE, type Role } from "@/lib/roles";

export { ROLE_COOKIE };
export const LANG_COOKIE = "ct_lang";

/**
 * Role, language, the signed-in account and its staff role (if any) for this request. Citizen and public screens
 * need no account; officer, contractor and NGO roles come only from a signed-in staff account
 * (see effectiveRole), so a role cookie set in the browser cannot grant them.
 */
export async function getSession(): Promise<{ role: Role | null; lang: Lang; account: UserAccount | null; staff: StaffAccount | null }> {
  const store = await cookies();
  const cookieRole = store.get(ROLE_COOKIE)?.value;
  const lang = store.get(LANG_COOKIE)?.value;
  const [account, staff] = await Promise.all([getAccount(), getStaff()]);
  return { role: effectiveRole(isRole(cookieRole) ? cookieRole : null, staff), lang: isLang(lang) ? lang : "bn", account, staff };
}
