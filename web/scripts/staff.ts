/**
 * Staff accounts from the command line. Day-to-day, an admin manages accounts and organisations
 * in the app (/admin); this script creates the first admin and can list accounts.
 * It uses the same rules and audit entries as the admin screen (src/lib/admin.ts).
 *
 *   STAFF_PASSWORD=... pnpm staff add --email <real email> --name "<full name>" --role admin
 *   pnpm staff add --email <email of someone who signed in with Google> --name "<name>" --role admin
 *   pnpm staff list
 *   pnpm staff orgs
 *
 * Passwords come from STAFF_PASSWORD, never from the command line (shell history).
 */
import { createStaffAccount, listOrganisations, listStaffAccounts, type Actor } from "@/lib/admin";

const ACTOR: Actor = { role: "system", name: "Staff account script" };

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const command = process.argv[2];
  if (command === "list") {
    const accounts = await listStaffAccounts();
    for (const a of accounts) console.log(`${a.active ? "active  " : "inactive"} ${a.role.padEnd(10)} ${a.email.padEnd(36)} ${a.name}`);
    if (!accounts.length) console.log("(no staff accounts)");
    return;
  }
  if (command === "orgs") {
    const { contractors, ngos } = await listOrganisations();
    for (const c of contractors) console.log(`contractor #${c.id}  ${c.name}${c.detail ? ` (${c.detail})` : ""}${c.active ? "" : "  [inactive]"}`);
    for (const n of ngos) console.log(`ngo        #${n.id}  ${n.name}${n.active ? "" : "  [inactive]"}`);
    return;
  }
  if (command === "add") {
    await createStaffAccount(
      { email: arg("email"), name: arg("name"), role: arg("role"), orgId: arg("org"), password: process.env.STAFF_PASSWORD || undefined },
      ACTOR,
    );
    console.log(`added ${arg("role")} ${arg("email")}`);
    return;
  }
  throw new Error("Commands: add | list | orgs (see the header of scripts/staff.ts).");
}

main().catch((e) => {
  const issues = (e as { issues?: { message: string }[] }).issues;
  console.error(issues?.length ? issues.map((i) => i.message).join("\n") : e instanceof Error ? e.message : e);
  process.exit(1);
});
