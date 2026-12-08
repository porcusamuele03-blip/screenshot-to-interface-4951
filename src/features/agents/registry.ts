/**
 * Registry of the agents the common engine can execute. Adding an agent here
 * (plus its runner) activates it without changing quotas, stop checks or recovery.
 * Agents never delegate: only the Manager delegates, with depth 1.
 */
export type AgentId = "market" | "product" | "marketing" | "sales" | "support" | "finance";

export type AgentCapability = {
  id: AgentId;
  executable: boolean;
  usesWeb: boolean;
  // Future autonomy hook: periodic runs go through the task queue and stay off until the owner enables autonomy.
  schedule: "manuale" | "periodica (non attiva)";
};

export const AGENT_REGISTRY: Record<AgentId, AgentCapability> = {
  market: { id: "market", executable: true, usesWeb: true, schedule: "manuale" },
  product: { id: "product", executable: true, usesWeb: true, schedule: "manuale" },
  marketing: { id: "marketing", executable: true, usesWeb: false, schedule: "manuale" },
  sales: { id: "sales", executable: true, usesWeb: false, schedule: "manuale" },
  support: { id: "support", executable: true, usesWeb: false, schedule: "manuale" },
  finance: { id: "finance", executable: true, usesWeb: false, schedule: "manuale" },
};

export const ORCHESTRATION_LIMITS = { agentsPerMessage: 2, delegationDepth: 1 } as const;

// Owner-approved AI limits (Fase 3). Calls are counted, not euros: they are no euro cap.
export const AI_LIMITS = {
  perMessage: 4,
  daily: 60,
  monthly: 300,
  globalMonthly: 3000,
  maxOutputTokens: 8000,
  timeoutMs: 120_000,
} as const;

// Validity windows for reuse of saved results.
export const FRESHNESS = {
  marketDays: 14,
  pricesHours: 48,
} as const;

export function isFresh(dateIso: string, kind: "market" | "prices", now = new Date()) {
  const age = now.getTime() - new Date(dateIso).getTime();
  const max = kind === "market" ? FRESHNESS.marketDays * 86_400_000 : FRESHNESS.pricesHours * 3_600_000;
  return Number.isFinite(age) && age >= 0 && age <= max;
}
