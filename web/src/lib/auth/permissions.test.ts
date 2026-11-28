import assert from "node:assert/strict";
import { test } from "node:test";
import { assigneeOf, canSubmitRepairFor, effectiveRole, isOfficer, staffFromRow, type StaffAccount } from "./permissions";

const officer: StaffAccount = { userId: "u1", role: "officer", name: "Ward Officer", contractorId: null, ngoId: null };
const contractorA: StaffAccount = { userId: "u2", role: "contractor", name: "Contractor A", contractorId: 1, ngoId: null };
const ngo: StaffAccount = { userId: "u3", role: "ngo", name: "Volunteer Group", contractorId: null, ngoId: 7 };

test("staffFromRow accepts active, consistent rows only", () => {
  const row = { user_id: "u2", role: "contractor", display_name: " Contractor A ", contractor_id: 1, ngo_id: null, active: true };
  assert.deepEqual(staffFromRow(row), contractorA);
  assert.equal(staffFromRow({ ...row, active: false }), null);
  assert.equal(staffFromRow({ ...row, contractor_id: null }), null);
  assert.equal(staffFromRow({ ...row, role: "citizen" }), null);
  assert.equal(staffFromRow(null), null);
  // An officer row never carries an organisation, even if one slipped in.
  assert.deepEqual(staffFromRow({ ...row, role: "officer", display_name: "Ward Officer", user_id: "u1" }), officer);
});

test("a role cookie never grants a staff role; only a signed-in account does", () => {
  assert.equal(effectiveRole("officer", null), null);
  assert.equal(effectiveRole("contractor", null), null);
  assert.equal(effectiveRole(null, officer), "officer");
  assert.equal(effectiveRole("contractor", officer), "officer");
  // Citizen and public screens stay open without an account, also for staff browsing them.
  assert.equal(effectiveRole("citizen", null), "citizen");
  assert.equal(effectiveRole("public", officer), "public");
});

test("crews act only for their own organisation", () => {
  assert.deepEqual(assigneeOf(contractorA), { contractorId: 1 });
  assert.deepEqual(assigneeOf(ngo), { ngoId: 7 });
  assert.equal(assigneeOf(officer), null);
});

test("repairs can be submitted only for the account's own work orders", () => {
  const forA = { assignee_type: "contractor", contractor_id: 1, ngo_id: null };
  const forB = { assignee_type: "contractor", contractor_id: 2, ngo_id: null };
  const forNgo = { assignee_type: "ngo", contractor_id: null, ngo_id: 7 };
  assert.equal(canSubmitRepairFor(contractorA, forA), true);
  assert.equal(canSubmitRepairFor(contractorA, forB), false);
  assert.equal(canSubmitRepairFor(contractorA, forNgo), false);
  assert.equal(canSubmitRepairFor(ngo, forNgo), true);
  assert.equal(canSubmitRepairFor(ngo, forA), false);
  assert.equal(canSubmitRepairFor(officer, forA), false);
  assert.equal(canSubmitRepairFor(null, forA), false);
});

test("only officers are officers", () => {
  assert.equal(isOfficer(officer), true);
  assert.equal(isOfficer(contractorA), false);
  assert.equal(isOfficer(null), false);
});

test("an admin is not a case-working role, and staff of an inactive organisation lose access", () => {
  const admin: StaffAccount = { userId: "u9", role: "admin", name: "City Admin", contractorId: null, ngoId: null };
  assert.equal(effectiveRole(null, admin), null);
  assert.equal(effectiveRole("officer", admin), null);
  assert.equal(isOfficer(admin), false);
  const row = { user_id: "u2", role: "contractor", display_name: "Contractor A", contractor_id: 1, ngo_id: null, active: true };
  assert.equal(staffFromRow({ ...row, contractor: { active: false } }), null);
  assert.deepEqual(staffFromRow({ ...row, contractor: { active: true } }), contractorA);
  assert.deepEqual(staffFromRow({ ...row, role: "admin", display_name: "City Admin", user_id: "u9" }), admin);
});
