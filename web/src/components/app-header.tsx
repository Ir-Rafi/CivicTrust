import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { LanguageToggle } from "@/components/language-toggle";
import { ProfileMenu } from "@/components/profile-menu";
import { RoleNav } from "@/components/role-nav";
import { ThemeToggle } from "@/components/theme-toggle";
import { STAFF_HOME } from "@/lib/auth/permissions";
import { getAccount, getStaff, getStaffOrganisation } from "@/lib/auth/server";
import { authConfigured } from "@/lib/env";
import { dict, type Lang } from "@/lib/i18n";
import { getLang } from "@/lib/session";

function Brand({ name, inverted = false }: { name: string; inverted?: boolean }) {
  const split = name === "CivicTrust";
  return (
    <Link href="/" className="brand-group">
      <Image src="/brand/civictrust-mark.png" alt="" width={40} height={40} priority className="brand-logo" />
      <span className={`brand-name${inverted ? " brand-name-inverted" : ""}`}>
        {split ? (
          <>
            Civic<span className="brand-name-accent">Trust</span>
          </>
        ) : (
          name
        )}
      </span>
    </Link>
  );
}

async function ProfileSlot({ lang }: { lang: Lang }) {
  const [account, staff] = await Promise.all([getAccount(), getStaff()]);
  const organisation = staff ? await getStaffOrganisation() : null;
  const t = dict(lang);
  return (
    <ProfileMenu
      account={
        account && {
          name: staff?.name ?? account.name,
          email: account.email,
          role: staff ? t.admin.roleNames[staff.role] : t.roles.citizen,
          organisation,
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
  );
}

export async function AppHeader() {
  const lang = await getLang();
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
            <Suspense fallback={<div className="skeleton" style={{ width: 40, height: 40, borderRadius: "var(--radius-full)" }} />}>
              <ProfileSlot lang={lang} />
            </Suspense>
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
  const lang = await getLang();
  const t = dict(lang);
  return (
    <footer className="site-footer">
      <div className="container footer-grid">
        <div>
          <div className="brand-name brand-name-inverted" style={{ fontSize: "1.35rem", marginBottom: 8 }}>
            Civic<span className="brand-name-accent">Trust</span>
          </div>
          <p className="footer-about">{t.footer.about}</p>
        </div>
        <div>
          <div className="footer-heading">
            {t.footer.pages}
          </div>
          <ul className="footer-links">
            <li>
              <Link prefetch={false} href="/docs">{t.nav.docs}</Link>
            </li>
            <li>
              <Link prefetch={false} href="/architecture">{t.nav.architecture}</Link>
            </li>
            <li>
              <Link prefetch={false} href="/data">{t.nav.data}</Link>
            </li>
            <li>
              <Link prefetch={false} href="/security">{t.nav.security}</Link>
            </li>
            <li>
              <Link prefetch={false} href="/model-card">{t.nav.modelCard}</Link>
            </li>
            <li>
              <Link prefetch={false} href="/impact">{t.nav.impact}</Link>
            </li>
            <li>
              <Link prefetch={false} href="/audit">{t.nav.audit}</Link>
            </li>
            <li>
              <Link prefetch={false} href="/sign-in">{t.auth.staffLink}</Link>
            </li>
          </ul>
        </div>
        <div>
          <div className="footer-heading">
            {t.footer.attribution}
          </div>
          <p className="footer-about">{t.footer.osm}</p>
        </div>
      </div>
    </footer>
  );
}
