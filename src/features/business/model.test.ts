import { describe, it, expect } from "vitest";
import {
  demoState,
  emptyState,
  metrics,
  productFinancials,
  approvalAllowed,
  productSchema,
} from "./model";
describe("Financial records and owner spending rules", () => {
  it("calculates revenue, expenses and profit from the demo ledger", () => {
    const m = metrics(demoState());
    expect(m.revenue).toBe(24850);
    expect(m.expenses).toBe(8340);
    expect(m.profit).toBe(16510);
  });
  it("subtracts shipping, transaction fees and marketing from contribution", () => {
    expect(
      productFinancials({ price: 50, purchase: 20, shipping: 5, fees: 2, marketing: 8 }),
    ).toEqual({ gross: 30, margin: 60, contribution: 15 });
  });
  it("blocks authorizations exceeding maximum spending per operation", () => {
    const s = emptyState();
    s.settings.budget = 1000;
    s.settings.operationLimit = 100;
    expect(approvalAllowed(101, s)).toBe(false);
    expect(approvalAllowed(100, s)).toBe(true);
  });
  it("blocks authorizations exceeding remaining operational budget", () => {
    const s = emptyState();
    s.settings.budget = 100;
    s.settings.operationLimit = 200;
    s.ledger.push({
      id: "e",
      date: "2026-12-03",
      type: "expense",
      category: "Marketing",
      description: "Recorded cost",
      amount: 80,
    });
    expect(approvalAllowed(21, s)).toBe(false);
    expect(approvalAllowed(20, s)).toBe(true);
  });
  it("blocks approvals while emergency stop is active", () => {
    const s = emptyState();
    s.settings.budget = 1000;
    s.settings.operationLimit = 100;
    s.settings.stopped = true;
    expect(approvalAllowed(0, s)).toBe(false);
  });
  it("starts real workspaces without demo records", () => {
    const s = emptyState();
    expect(s.products).toHaveLength(0);
    expect(s.tasks).toHaveLength(0);
    expect(s.orders).toHaveLength(0);
    expect(metrics(s).revenue).toBe(0);
    expect(metrics(s).expenses).toBe(0);
  });
  it("filters financial results by record dates", () => {
    const s = demoState();
    const m = metrics(s, "2026-11-24");
    const actual = s.ledger
      .filter((r) => r.type === "revenue" && r.date >= "2026-11-24")
      .reduce((sum, r) => sum + r.amount, 0);
    expect(m.revenue).toBe(actual);
    expect(m.revenue).toBeLessThan(24850);
  });
  it("rejects negative purchase prices", () => {
    const p = demoState().products[0];
    if (!p) throw new Error("Missing fixture");
    expect(productSchema.safeParse({ ...p, purchase: -1 }).success).toBe(false);
  });
});
