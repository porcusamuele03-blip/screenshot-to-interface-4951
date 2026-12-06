import { describe, expect, it } from "vitest";
import { computeEconomics, known, missing, type EconomicsInput } from "./economics";
import { classify, potentialScore, reliabilityClass, reliabilityScore } from "./reliability";
import { channelStatus, assessChannels, recommendedChannels } from "@/features/channels/assess";
import { CHANNELS } from "@/features/channels/catalog";

const fees = (rate = 0.1, base: "lordo" | "netto" = "lordo") => ({
  commissionRate: known(rate),
  commissionFixed: known(0),
  commissionBase: base,
  paymentRate: known(0),
  paymentFixed: known(0),
  payoutDelayDays: missing(),
});
const input = (over: Partial<EconomicsInput> = {}): EconomicsInput => ({
  salePriceGross: known(122),
  purchaseUnit: known(30),
  purchaseIncludesVat: false,
  shippingToCustomer: known(5),
  moq: known(1),
  fees: fees(),
  vatRate: 0.22,
  purchaseVatDeductible: true,
  returnRate: 0,
  otherUnitCosts: 0,
  fixedMonthly: null,
  expectedMonthlyUnits: null,
  budget: 100,
  ...over,
});

describe("economics", () => {
  it("removes VAT, applies commission on the channel's base and computes contribution", () => {
    const e = computeEconomics(input());
    expect(e.netPrice).toBe(100);
    expect(e.breakdown["commissione"]).toBe(12.2); // 10% of gross
    expect(e.contribution).toBe(52.8);
    expect(e.marginPct).toBe(52.8);
    const net = computeEconomics(input({ fees: fees(0.1, "netto") }));
    expect(net.breakdown["commissione"]).toBe(10);
  });
  it("break-even price gives zero contribution", () => {
    const e = computeEconomics(input({ returnRate: 0.1 }));
    const at = computeEconomics(input({ returnRate: 0.1, salePriceGross: known(e.breakEvenGross!) }));
    expect(Math.abs(at.contribution!)).toBeLessThan(0.02);
  });
  it("is not calculable when an essential value is missing", () => {
    const e = computeEconomics(input({ shippingToCustomer: missing() }));
    expect(e.calculable).toBe(false);
    expect(e.contribution).toBeNull();
    expect(e.missing).toContain("costo di spedizione");
  });
  it("checks budget with the minimum order and keeps pessimistic below base", () => {
    const e = computeEconomics(input({ moq: known(5) }));
    expect(e.initialCapital).toBe(175);
    expect(e.budgetCompatible).toBe(false);
    expect(e.pessimisticContribution!).toBeLessThan(e.contribution!);
    expect(e.operatingResultMonthly).toBeNull();
  });
  it("non-deductible purchase VAT stays a cost", () => {
    const a = computeEconomics(input({ purchaseIncludesVat: true, purchaseVatDeductible: true }));
    const b = computeEconomics(input({ purchaseIncludesVat: true, purchaseVatDeductible: false }));
    expect(b.contribution!).toBeLessThan(a.contribution!);
  });
});

describe("reliability and blockers", () => {
  it("maps thresholds", () => {
    expect(reliabilityClass(39)).toBe("dati insufficienti");
    expect(reliabilityClass(40)).toBe("da approfondire");
    expect(reliabilityClass(70)).toBe("candidato valutabile");
    expect(reliabilityClass(85)).toBe("affidabilità elevata");
  });
  it("scores reliability separately from potential", () => {
    expect(reliabilityScore({ essentialVerified: 5, essentialTotal: 5, distinctDomains: 3, datedRecentShare: 1, supplierVerified: true }).score).toBe(100);
    expect(reliabilityScore({ essentialVerified: 0, essentialTotal: 5, distinctDomains: 0, datedRecentShare: 0, supplierVerified: false }).score).toBe(0);
    expect(potentialScore({ marginPct: 40, demand: "alta", trend: "crescente", competition: "bassa", budgetCompatible: true, deliveryDays: 3, returnRisk: "bassa", complianceIssue: false }).score).toBe(100);
  });
  const ok = { contribution: 10, budgetCompatible: true, supplierVerified: true, complianceIssue: false, compatibleChannels: 1, pendingChannels: 0, essentialMissing: [], reliability: 80, pricesFresh: true };
  it("a high score cannot compensate blocking criteria", () => {
    expect(classify(ok).classification).toBe("raccomandabile");
    expect(classify({ ...ok, contribution: -1 }).classification).toBe("esclusa");
    expect(classify({ ...ok, budgetCompatible: false }).classification).toBe("esclusa");
    expect(classify({ ...ok, complianceIssue: true }).classification).toBe("da approfondire");
    expect(classify({ ...ok, compatibleChannels: 0 }).classification).toBe("esclusa");
    expect(classify({ ...ok, supplierVerified: false }).classification).toBe("da approfondire");
    expect(classify({ ...ok, essentialMissing: ["prezzo"] }).classification).toBe("da approfondire");
    expect(classify({ ...ok, reliability: 69 }).classification).toBe("da approfondire");
    expect(classify({ ...ok, pricesFresh: false }).classification).toBe("da approfondire");
  });
});

describe("channels", () => {
  const byId = (id: string) => CHANNELS.find((c) => c.id === id)!;
  it("excludes Vinted for dropshipping and retailers on eBay/Amazon", () => {
    expect(channelStatus(byId("vinted"), "dropshipping", "grossista").status).toBe("escluso");
    expect(channelStatus(byId("ebay"), "dropshipping", "rivenditore").status).toBe("escluso");
    expect(channelStatus(byId("amazon"), "dropshipping", "rivenditore").status).toBe("escluso");
    expect(channelStatus(byId("ebay"), "dropshipping", "grossista").status).toBe("da verificare");
  });
  it("never admits a channel without an official rule", () => {
    expect(channelStatus(byId("subito"), "dropshipping", "grossista").status).toBe("da verificare");
    expect(channelStatus(byId("shopify"), "dropshipping", "grossista").status).toBe("da verificare");
  });
  it("keeps technical integration separate and recommends only admitted, profitable channels", () => {
    const { fees: _f, ...base } = input();
    const list = assessChannels(base, "dropshipping", "grossista");
    expect(list.every((c) => c.technical !== "collegata")).toBe(true);
    expect(recommendedChannels(list).map((c) => c.channel)).toEqual(["own_store"]);
  });
});
