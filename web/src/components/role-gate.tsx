import { signOut } from "@/app/actions/auth";
import { SignInPanel } from "@/components/auth/sign-in-panel";
import { RoleLink } from "@/components/role-link";
import { isStaffRole, type StaffAccount } from "@/lib/auth/permissions";
import { authConfigured, googleSignInEnabled } from "@/lib/env";
import { dict, fill, type Lang } from "@/lib/i18n";
import type { Role } from "@/lib/roles";

/**
 * Shown when a role screen is opened without that role. Citizen and public screens open with one
 * click (no account). Officer, contractor and NGO screens need a signed-in staff account: a sign-in
 * panel, or a sign-out if another account is signed in.
 */
export function RoleGate({ role, lang, staff = null }: { role: Role; lang: Lang; staff?: StaffAccount | null }) {
  const t = dict(lang);
  if (!isStaffRole(role)) {
    return (
      <div className="card card-low" style={{ maxWidth: 560 }}>
        <h1 className="headline-small">{t.roles[role]}</h1>
        <p className="body-medium" style={{ margin: "6px 0 16px" }}>
          {t.roleBlurb[role]}
        </p>
        <RoleLink role={role} className="btn btn-filled">
          {fill(t.common.continueAs, { role: t.roles[role] })}
        </RoleLink>
      </div>
    );
  }

  if (staff && staff.role !== role) {
    return (
      <div className="card card-low stack" style={{ maxWidth: 560, gap: 12 }}>
        <h1 className="headline-small">{t.roles[role]}</h1>
        <p className="body-medium">{fill(t.auth.wrongRole, { name: staff.name, role: t.admin.roleNames[staff.role], wanted: t.roles[role] })}</p>
        <form action={signOut}>
          <button type="submit" className="btn btn-tonal">
            {t.auth.signOut}
          </button>
        </form>
      </div>
    );
  }

  return (
    <SignInPanel
      labels={t.auth}
      heading={`${t.roles[role]} · ${t.auth.title}`}
      blurb={`${t.roleBlurb[role]} ${t.auth.intro}`}
      enabled={authConfigured()}
      google={googleSignInEnabled()}
    />
  );
}
