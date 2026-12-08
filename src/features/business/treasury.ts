import type { Economics } from "./economics";

/**
 * Budget position: the declared budget is a ceiling set by the owner, never money.
 * Only ledger records count as liquidity; approved, unused operations are committed sums.
 */
export type BudgetPosition = {
  declaredBudget: number; // commercial budget, advertising excluded
  liquidityRecorded: boolean;
  liquidity: number; // ledger revenue minus ledger expenses
  committed: number; // approved, not yet used purchases and refunds
  committedAds: number; // approved, not yet used campaigns (outside the commercial budget)
  available: number; // min(declared budget, liquidity) minus committed, never negative
  aiCallsMonth: number; // AI running cost, counted in calls, not euros
  exaEurMonth: number;
};

export function budgetPosition(i: {
  declaredBudget: number;
  ledger: { type: "revenue" | "expense"; amount: number }[];
  approvals: { kind: string; status: string; amount: number | null }[];
  aiCallsMonth: number;
  exaEurMonth: number;
}): BudgetPosition {
  const sum = (t: string) => i.ledger.filter((r) => r.type === t).reduce((s, r) => s + r.amount, 0);
  const liquidity = round(sum("revenue") - sum("expense"));
  const open = i.approvals.filter((a) => a.status === "approvata");
  const total = (kinds: string[]) =>
    round(open.filter((a) => kinds.includes(a.kind)).reduce((s, a) => s + (a.amount ?? 0), 0));
  const committed = total(["acquisto", "rimborso"]);
  return {
    declaredBudget: i.declaredBudget,
    liquidityRecorded: i.ledger.length > 0,
    liquidity,
    committed,
    committedAds: total(["campagna"]),
    available: Math.max(0, round(Math.min(i.declaredBudget, liquidity) - committed)),
    aiCallsMonth: i.aiCallsMonth,
    exaEurMonth: i.exaEurMonth,
  };
}

export type Verdict = "sostenibile" | "non sostenibile" | "non verificabile";
export type Sustainability = { verdict: Verdict; reasons: string[]; warnings: string[] };

/** Loss prevention: deterministic, from saved economics and the budget position. */
export function sustainability(
  e: Economics | null,
  p: BudgetPosition,
  pricesFresh: boolean,
): Sustainability {
  const warnings: string[] = [];
  if (!e || !e.calculable)
    return {
      verdict: "non verificabile",
      reasons: [
        `Economia non calcolabile: mancano ${e?.missing.join(", ") || "i dati economici"}.`,
      ],
      warnings,
    };
  const reasons: string[] = [];
  if ((e.contribution ?? 0) <= 0)
    reasons.push(
      "Margine di contribuzione nullo o negativo: l'operazione genererebbe una perdita.",
    );
  const capital = e.initialCapital ?? 0;
  if (capital > p.declaredBudget)
    reasons.push(
      `Capitale iniziale ${capital.toFixed(2)} € superiore al budget dichiarato ${p.declaredBudget.toFixed(2)} €.`,
    );
  if (reasons.length) return { verdict: "non sostenibile", reasons, warnings };
  if (!pricesFresh) warnings.push("Prezzi più vecchi di 48 ore: da riverificare prima di operare.");
  if ((e.pessimisticContribution ?? 0) < 0)
    warnings.push("Nello scenario pessimista il margine diventa negativo.");
  if (capital > 0 && !p.liquidityRecorded)
    return {
      verdict: "non verificabile",
      reasons: ["Nessuna liquidità registrata: il budget dichiarato non è denaro disponibile."],
      warnings,
    };
  if (capital > p.available)
    return {
      verdict: "non sostenibile",
      reasons: [
        `Capitale iniziale ${capital.toFixed(2)} € superiore alla disponibilità reale ${p.available.toFixed(2)} €.`,
      ],
      warnings,
    };
  return {
    verdict: "sostenibile",
    reasons: ["Margine positivo e capitale iniziale coperto."],
    warnings,
  };
}

const round = (n: number) => Math.round(n * 100) / 100;
