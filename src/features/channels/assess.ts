import {
  computeEconomics,
  type EconomicsInput,
  type Economics,
} from "@/features/business/economics";
import { CHANNELS } from "./catalog";
import type {
  BusinessModel,
  ChannelStatus,
  SalesChannel,
  SupplierType,
  TechnicalStatus,
} from "./types";

export type ChannelAssessment = {
  channel: string;
  name: string;
  status: ChannelStatus;
  reason: string;
  technical: TechnicalStatus;
  economics: Economics;
  ruleSource: string | null;
  ruleCheckedAt: string | null;
};

/** Commercial compatibility for one product on one channel. Never "ammesso" without a rule. */
export function channelStatus(
  c: SalesChannel,
  model: BusinessModel,
  supplierType: SupplierType,
): { status: ChannelStatus; reason: string } {
  if (c.excludedSupplierTypes?.includes(supplierType))
    return {
      status: "escluso",
      reason: `Fornitore di tipo "${supplierType}" non ammesso su ${c.name} per questo modello.`,
    };
  const rule = c.rules[model];
  if (!rule)
    return {
      status: "da verificare",
      reason: "Nessuna regola ufficiale verificata per questo modello commerciale.",
    };
  return rule;
}

export function assessChannels(
  base: Omit<EconomicsInput, "fees">,
  model: BusinessModel,
  supplierType: SupplierType,
  channels: SalesChannel[] = CHANNELS,
): ChannelAssessment[] {
  return channels.map((c) => {
    const s = channelStatus(c, model, supplierType);
    return {
      channel: c.id,
      name: c.name,
      ...s,
      technical: c.technical,
      economics: computeEconomics({ ...base, fees: c.fees }),
      ruleSource: c.ruleSource,
      ruleCheckedAt: c.ruleCheckedAt,
    };
  });
}

/** Channels to recommend: commercially admitted and with a positive calculable contribution. */
export function recommendedChannels(list: ChannelAssessment[]) {
  return list
    .filter(
      (a) =>
        a.status === "ammesso" && a.economics.calculable && (a.economics.contribution ?? 0) > 0,
    )
    .sort((a, b) => (b.economics.contribution ?? 0) - (a.economics.contribution ?? 0));
}
