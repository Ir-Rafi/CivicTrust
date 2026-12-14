import "server-only";
import { cookies } from "next/headers";
import { cache } from "react";
import { getAccount, getStaff } from "@/lib/auth/server";
import { effectiveRole, type StaffAccount, type UserAccount } from "@/lib/auth/permissions";
import { isLang, type Lang } from "@/lib/i18n";
import { isRole, ROLE_COOKIE, type Role } from "@/lib/roles";

export { ROLE_COOKIE };
export const LANG_COOKIE = "ct_lang";

/**
 * Current UI language from the cookie only. Avoids calling getAccount()/getStaff() on public or
 * static screens so signed-in visitors do not pay auth + database round-trips just to read `lang`.
 */
export const getLang = cache(async (): Promise<Lang> => {
  const lang = (await cookies()).get(LANG_COOKIE)?.value;
  return isLang(lang) ? lang : "bn";
});

/**
 * Role, language, the signed-in account and its staff role (if any) for this request. The public portal needs no account.
 * Citizens sign in to report issues. Officer, contractor and NGO roles come only from a signed-in staff account
 * (see effectiveRole), so a role cookie set in the browser cannot grant them.
 */
export const getSession = cache(
  async (): Promise<{ role: Role | null; lang: Lang; account: UserAccount | null; staff: StaffAccount | null }> => {
    const store = await cookies();
    const cookieRole = store.get(ROLE_COOKIE)?.value;
    const lang = store.get(LANG_COOKIE)?.value;
    const [account, staff] = await Promise.all([getAccount(), getStaff()]);
    return { role: effectiveRole(isRole(cookieRole) ? cookieRole : null, staff), lang: isLang(lang) ? lang : "bn", account, staff };
  },
);
