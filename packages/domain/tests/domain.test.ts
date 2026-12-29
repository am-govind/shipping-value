import test from "node:test";
import assert from "node:assert/strict";

import {
  addMoney,
  formatMoney,
  formatMoneyCompact,
  isMoney,
  parseMoneyInput,
  subtractMoney,
} from "../src/money.ts";
import { P, can, capabilities } from "../src/permissions.ts";
import { formatDerived, formatMeasurement } from "../src/measure.ts";

test("money arithmetic and Indian formatting avoid floating-point drift", () => {
  assert.equal(isMoney("1250000.50"), true);
  assert.equal(isMoney("12.345"), false);
  assert.equal(parseMoneyInput("₹ 12,50,000.5"), "1250000.50");
  assert.equal(parseMoneyInput("not-money"), null);

  assert.equal(addMoney("0.10", "0.20", null, undefined), "0.30");
  assert.equal(subtractMoney("100.00", "0.25"), "99.75");
  assert.equal(formatMoney("1250000.50", "INR"), "₹12,50,000.50");
  assert.equal(formatMoney("1250000.00", "USD", { decimals: false }), "$1,250,000");
  assert.equal(formatMoneyCompact("15000000.00", "INR"), "₹1.50 Cr");
  assert.equal(formatMoneyCompact("250000.00", "INR"), "₹2.50 L");
});

test("permissions and capabilities enforce RBAC and system admin bypass", () => {
  assert.equal(can([P.DEAL_READ, P.DEAL_WRITE], false, P.DEAL_WRITE), true);
  assert.equal(can([P.DEAL_READ], false, P.DEAL_WRITE), false);
  assert.equal(can([], true, P.TENANT_MANAGE), true);

  const caps = capabilities({
    permissions: [P.SALES_READ, P.INVENTORY_READ],
    role_keys: ["salesperson"],
  });
  assert.equal(caps.workspaceMode, "sales");
  assert.equal(caps.dashboardKind, "salesperson");
  assert.equal(caps.salesSurface, "inventory");
  assert.equal(caps.canViewSalesLeads, true);
  assert.equal(caps.canReviewBranchReceipts, false);
});

test("measurement formatting preserves entered units and labels derived values", () => {
  assert.equal(formatMeasurement(null), "—");
  assert.equal(formatMeasurement({ value: "2.5", unit: "acre" }), "2.5 acre");
  assert.equal(formatDerived(null), "—");
  assert.equal(formatDerived({ value: "10117.14", unit: "m²", derived: true, formula: "acre->sqm", sources: {} }), "≈ 10,117 m² (derived)");
});
