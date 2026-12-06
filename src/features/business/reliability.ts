/** Deterministic scores: commercial potential and data reliability, kept separate. */
export type Level = "alta" | "media" | "bassa" | "sconosciuta";

export const RELIABILITY_CLASSES = [
  { min: 85, label: "affidabilità elevata" },
  { min: 70, label: "candidato valutabile" },
  { min: 40, label: "da approfondire" },
  { min: 0, label: "dati insufficienti" },
] as const;
export const RECOMMEND_MIN_RELIABILITY = 70;

export function reliabilityClass(score: number) {
  return RELIABILITY_CLASSES.find((c) => score >= c.min)!.label;
}

export type ReliabilityInput = {
  essentialVerified: number; // verified essential facts
  essentialTotal: number;
  distinctDomains: number;
  datedRecentShare: number; // 0..1 of cited sources dated within 12 months
  supplierVerified: boolean;
};

export function reliabilityScore(r: ReliabilityInput) {
  const reasons: string[] = [];
  const facts = r.essentialTotal ? Math.round((r.essentialVerified / r.essentialTotal) * 40) : 0;
  reasons.push(`Dati essenziali verificati ${r.essentialVerified}/${r.essentialTotal}: ${facts}/40`);
  const domains = r.distinctDomains >= 3 ? 20 : r.distinctDomains === 2 ? 12 : r.distinctDomains === 1 ? 5 : 0;
  reasons.push(`Fonti indipendenti (${r.distinctDomains} domini): ${domains}/20`);
  const recency = Math.round(Math.max(0, Math.min(1, r.datedRecentShare)) * 15);
  reasons.push(`Fonti datate e recenti: ${recency}/15`);
  const supplier = r.supplierVerified ? 25 : 0;
  reasons.push(`Fornitore con pagina propria e dato commerciale verificato: ${supplier}/25`);
  return { score: Math.min(100, facts + domains + recency + supplier), reasons };
}

export type PotentialInput = {
  marginPct: number | null;
  demand: Level;
  trend: "crescente" | "stabile" | "calante" | "sconosciuta";
  competition: Level;
  budgetCompatible: boolean | null;
  deliveryDays: number | null;
  returnRisk: Level;
  complianceIssue: boolean;
};

export function potentialScore(p: PotentialInput) {
  const reasons: string[] = [];
  const m = p.marginPct === null ? 0 : Math.round(Math.max(0, Math.min(40, p.marginPct)) / 40 * 35);
  reasons.push(`Margine: ${m}/35`);
  const d = { alta: 14, media: 9, bassa: 3, sconosciuta: 0 }[p.demand] + { crescente: 6, stabile: 3, calante: 0, sconosciuta: 0 }[p.trend];
  reasons.push(`Domanda e tendenza: ${d}/20`);
  const c = { bassa: 15, media: 9, alta: 3, sconosciuta: 0 }[p.competition];
  reasons.push(`Concorrenza: ${c}/15`);
  const b = p.budgetCompatible ? 10 : 0;
  reasons.push(`Budget: ${b}/10`);
  const l = p.deliveryDays === null ? 0 : p.deliveryDays <= 5 ? 10 : p.deliveryDays <= 10 ? 6 : 2;
  reasons.push(`Logistica: ${l}/10`);
  const r = p.complianceIssue ? 0 : { bassa: 10, media: 6, alta: 2, sconosciuta: 0 }[p.returnRisk];
  reasons.push(`Resi e conformità: ${r}/10`);
  return { score: m + d + c + b + l + r, reasons };
}

export type Classification = "raccomandabile" | "da approfondire" | "esclusa";
export type BlockerInput = {
  contribution: number | null;
  budgetCompatible: boolean | null;
  supplierVerified: boolean;
  complianceIssue: boolean;
  compatibleChannels: number; // admitted with positive contribution
  pendingChannels: number; // "da verificare"
  essentialMissing: string[];
  reliability: number;
  pricesFresh: boolean;
};

/** Blocking criteria: a high potential score never compensates them. */
export function classify(b: BlockerInput): { classification: Classification; blockers: string[] } {
  const hard: string[] = [];
  const soft: string[] = [];
  if (b.contribution !== null && b.contribution <= 0) hard.push("Margine di contribuzione negativo o nullo");
  if (b.budgetCompatible === false) hard.push("Capitale iniziale superiore al budget commerciale");
  if (b.compatibleChannels === 0 && b.pendingChannels === 0) hard.push("Nessun canale di vendita compatibile");
  if (b.essentialMissing.length) soft.push(`Dati economici essenziali mancanti: ${b.essentialMissing.join(", ")}`);
  if (!b.supplierVerified) soft.push("Fornitore non sufficientemente verificato");
  // Flagged by the agent from page text: never auto-cleared, but it needs a human check, not an auto-exclusion.
  if (b.complianceIssue) soft.push("Possibile problema di sicurezza o conformità da verificare");
  if (b.compatibleChannels === 0 && b.pendingChannels > 0) soft.push("Canali solo da verificare");
  if (b.reliability < RECOMMEND_MIN_RELIABILITY) soft.push(`Affidabilità dei dati inferiore a ${RECOMMEND_MIN_RELIABILITY}`);
  if (!b.pricesFresh) soft.push("Prezzi più vecchi di 48 ore: da riverificare");
  const blockers = [...hard, ...soft];
  return { classification: hard.length ? "esclusa" : soft.length ? "da approfondire" : "raccomandabile", blockers };
}
