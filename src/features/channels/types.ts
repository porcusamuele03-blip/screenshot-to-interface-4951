import type { ChannelFees } from "@/features/business/economics";

export type BusinessModel = "dropshipping" | "rivendita" | "usato_privato";
export type ChannelStatus = "ammesso" | "escluso" | "da verificare";
export type TechnicalStatus = "non disponibile" | "solo valutazione" | "collegata";
export type SupplierType =
  "grossista" | "produttore" | "piattaforma dropshipping" | "rivenditore" | "sconosciuto";

/** A sales channel. New marketplaces are added as catalog entries plus, later, an adapter. */
export type SalesChannel = {
  id: string;
  name: string;
  // Commercial rules, from dated official sources. Missing rule → "da verificare".
  rules: Partial<Record<BusinessModel, { status: ChannelStatus; reason: string }>>;
  excludedSupplierTypes?: SupplierType[]; // e.g. buying from another retailer
  sellerRequirements: string;
  fees: ChannelFees;
  feesNote: string;
  technical: TechnicalStatus; // integration availability, separate from compatibility
  ruleSource: string | null;
  ruleCheckedAt: string | null; // ISO date
};
