import Image from "next/image";
import Link from "next/link";
import { LanguageToggle } from "@/components/language-toggle";
import { ProfileMenu } from "@/components/profile-menu";
import { RoleNav } from "@/components/role-nav";
import { ThemeToggle } from "@/components/theme-toggle";
import { STAFF_HOME } from "@/lib/auth/permissions";
import { getStaffOrganisation } from "@/lib/auth/server";
import { authConfigured } from "@/lib/env";
import { dict } from "@/lib/i18n";
import { getSession } from "@/lib/session";

function Brand({ name }: { name: string }) {
  return (
    <Link href="/" className="brand-group">
      <Image src="/brand/civictrust-mark.png" alt="" width={40} height={40} priority className="brand-logo" />
      <span className="brand-name">{name}</span>
    </Link>
  );
}

export async function AppHeader() {
  const { lang, account, staff } = await getSession();
  const t = dict(lang);
  return (
    <header className="app-bar">
      <div className="container app-bar-content">
        <Brand name="CivicTrust" />
        <RoleNav labels={t.roles} auditLabel={t.auditTab} navLabel={t.switchRole} menuLabel={t.menu} />
        <div className="header-actions">
          <ThemeToggle label={t.theme} />
          <LanguageToggle lang={lang} label={t.language} short={t.languageShort} />
          {authConfigured() && (
            <ProfileMenu
              account={
                account && {
                  name: staff?.name ?? account.name,
                  email: account.email,
                  role: staff ? t.admin.roleNames[staff.role] : t.roles.citizen,
                  organisation: await getStaffOrganisation(),
                }
              }
              links={
                staff
                  ? [{ href: STAFF_HOME[staff.role], label: t.admin.roleNames[staff.role] }]
                  : account
                    ? [{ href: "/citizen", label: t.citizen.myReports }]
                    : [
                        { href: "/citizen", label: t.auth.citizenLink },
                        { href: "/sign-in", label: t.auth.staffLink },
                      ]
              }
              labels={{ menu: t.auth.account, signIn: t.auth.signIn, signOut: t.auth.signOut, signedInAs: t.auth.signedInAs }}
            />
          )}
        </div>
      </div>
    </header>
  );
}

export function AppHeaderFallback() {
  return (
    <header className="app-bar">
      <div className="container app-bar-content">
        <Brand name="CivicTrust" />
      </div>
    </header>
  );
}

export async function AppFooter() {
  const { lang } = await getSession();
  const t = dict(lang);
  return (
    <footer className="site-footer">
      <div className="container footer-grid">
        <div>
          <div style={{ fontWeight: 600, fontSize: "1.1rem", color: "var(--md-primary)", marginBottom: 6 }}>CivicTrust</div>
          <p className="label-small">{t.footer.about}</p>
        </div>
        <div>
          <div className="label-small" style={{ fontWeight: 600, marginBottom: 6 }}>
            {t.footer.pages}
          </div>
          <ul style={{ listStyle: "none", fontSize: "0.8rem", lineHeight: 2 }}>
            <li>
              <Link href="/docs">{t.nav.docs}</Link>
            </li>
            <li>
              <Link href="/architecture">{t.nav.architecture}</Link>
            </li>
            <li>
              <Link href="/data">{t.nav.data}</Link>
            </li>
            <li>
              <Link href="/security">{t.nav.security}</Link>
            </li>
            <li>
              <Link href="/model-card">{t.nav.modelCard}</Link>
            </li>
            <li>
              <Link href="/impact">{t.nav.impact}</Link>
            </li>
            <li>
              <Link href="/audit">{t.nav.audit}</Link>
            </li>
            <li>
              <Link href="/sign-in">{t.auth.staffLink}</Link>
            </li>
          </ul>
        </div>
        <div>
          <div className="label-small" style={{ fontWeight: 600, marginBottom: 6 }}>
            {t.footer.attribution}
          </div>
          <p className="label-small">{t.footer.osm}</p>
        </div>
      </div>
    </footer>
  );
}
