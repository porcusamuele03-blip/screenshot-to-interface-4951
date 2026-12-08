import { z } from "zod";
import { known, missing, type Economics, type Input } from "./economics";
import { classify } from "./reliability";
import { assessChannels, recommendedChannels } from "@/features/channels/assess";
import { CHANNELS } from "@/features/channels/catalog";
import type { BusinessModel, SupplierType } from "@/features/channels/types";

/**
 * Economic data the owner enters by hand. They are labelled "manuale", never "verificato":
 * they make the economics calculable but never raise the reliability score of the sources.
 */
const eur = z.number().min(0).max(100_000).nullable();
export const manualSchema = z.object({
  salePriceGross: eur,
  purchaseUnit: eur,
  shippingToCustomer: eur,
  moq: z.number().int().min(1).max(100_000).nullable(),
  // Total selling fees (marketplace + payment) for channels whose fees are not verified from an official source.
  fees: z
    .record(
      z.string().max(40),
      z.object({ ratePct: z.number().min(0).max(60), fixed: z.number().min(0).max(100) }),
    )
    .default({}),
});
export type ManualInputs = z.infer<typeof manualSchema>;

export function recomputeWithManual(i: {
  manual: ManualInputs;
  verified: { salePriceGross: Input; purchaseUnit: Input; shippingToCustomer: Input; moq: Input };
  settings: {
    model: BusinessModel;
    budget: number;
    vatRate: number;
    purchaseVatDeductible: boolean;
    returnRate: number;
    fixedMonthly: number | null;
  };
  supplierType: SupplierType;
  supplierVerified: boolean;
  complianceIssue: boolean;
  reliability: number;
}) {
  const pick = (k: keyof typeof i.verified): Input => {
    const m = i.manual[k];
    return m === null ? i.verified[k] : known(m, "manuale", "inserito dal proprietario");
  };
  const base = {
    salePriceGross: pick("salePriceGross"),
    purchaseUnit: pick("purchaseUnit"),
    purchaseIncludesVat: true,
    shippingToCustomer: pick("shippingToCustomer"),
    moq: pick("moq"),
    vatRate: i.settings.vatRate / 100,
    purchaseVatDeductible: i.settings.purchaseVatDeductible,
    returnRate: i.settings.returnRate / 100,
    otherUnitCosts: 0,
    fixedMonthly: i.settings.fixedMonthly,
    expectedMonthlyUnits: null,
    budget: i.settings.budget,
  };
  const catalog = CHANNELS.map((c) => {
    const f = i.manual.fees[c.id];
    // Verified official fees always win over a manual entry.
    if (!f || c.fees.commissionRate.value !== null) return c;
    const note = "commissione totale inserita dal proprietario";
    return {
      ...c,
      fees: {
        commissionRate: known(f.ratePct / 100, "manuale", note),
        commissionFixed: known(f.fixed, "manuale", note),
        commissionBase: "lordo" as const,
        paymentRate: known(0, "manuale", "inclusa nella commissione totale"),
        paymentFixed: known(0, "manuale", "inclusa nella commissione totale"),
        payoutDelayDays: missing(),
      },
    };
  });
  const channels = assessChannels(base, i.settings.model, i.supplierType, catalog);
  const rec = recommendedChannels(channels);
  // The best non-excluded channel with a calculable result drives the product economics.
  const lead: Economics =
    rec[0]?.economics ??
    channels
      .filter((c) => c.status !== "escluso" && c.economics.calculable)
      .sort((a, b) => (b.economics.contribution ?? 0) - (a.economics.contribution ?? 0))[0]
      ?.economics ??
    channels.find((c) => c.status !== "escluso")?.economics ??
    channels[0]!.economics;
  const { classification, blockers } = classify({
    contribution: lead.contribution,
    budgetCompatible: lead.budgetCompatible,
    supplierVerified: i.supplierVerified,
    complianceIssue: i.complianceIssue,
    compatibleChannels: rec.length,
    pendingChannels: channels.filter((c) => c.status === "da verificare").length,
    essentialMissing: lead.missing.filter(
      (m) => !m.includes("commission") && !m.includes("pagamento"),
    ),
    reliability: i.reliability,
    pricesFresh: true,
  });
  const origin = Object.fromEntries(
    (["salePriceGross", "purchaseUnit", "shippingToCustomer", "moq"] as const).map((k) => [
      k,
      base[k].status,
    ]),
  );
  return {
    channels,
    economics: lead,
    classification,
    blockers,
    origin,
    salePrice: base.salePriceGross,
  };
}
