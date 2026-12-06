import type { BusinessState } from "@/features/business/model";
import { ManagerRequestError } from "@/features/business/manager.server";
import { RESEARCH_LIMITS, normalizeText } from "@/features/business/research";
import { parseJson, runMarketResearch, type ResearchStore, type SearchCall } from "@/features/business/research.server";
import { runProductResearch, type SourcingStore } from "@/features/business/sourcing.server";
import { z } from "zod";
import { AgentRunner } from "./runner.server";
import { isFresh, ORCHESTRATION_LIMITS } from "./registry";

export type SharedMarket = { id: string; question: string; summary: string; date: string };
export type SharedOpportunity = { name: string; classification: string; potential: number; reliability: number; checkedAt: string };

const job = z.object({ delegate: z.boolean(), objective: z.string(), queries: z.array(z.string()) });
export const coordinationSchema = z.object({ market: job, product: job });
const jobJson = {
  type: "object",
  additionalProperties: false,
  properties: { delegate: { type: "boolean" }, objective: { type: "string" }, queries: { type: "array", items: { type: "string" } } },
  required: ["delegate", "objective", "queries"],
} as const;
export const coordinationJsonSchema = {
  type: "object",
  additionalProperties: false,
  properties: { market: jobJson, product: jobJson },
  required: ["market", "product"],
} as const;

const instructions = `Sei l'AI Manager di AI Entrepreneur (modello Dynamic, Limited Autonomy; dropshipping in Italia, budget commerciale 100 € pubblicità esclusa). Rispondi solo con JSON.
Puoi delegare a due agenti, una sola volta e senza deleghe a catena:
- market (Ricerca di mercato): domanda, tendenze, concorrenza e prezzi di mercato.
- product (Prodotti e fornitori): prodotti reali, fornitori, offerte, quantità minime, spedizioni, prezzi dei concorrenti.
In totale al massimo ${RESEARCH_LIMITS.queriesPerRequest} query web per messaggio, ripartite tra i due agenti.
Ricevi i risultati già salvati: se coprono già la domanda e sono validi (mercato entro 14 giorni), NON delegare di nuovo quell'agente.
Le query sono in linguaggio naturale, generiche, senza dati riservati (nomi dell'azienda, fornitori interni, clienti, prezzi o budget interni, email). Per product cerca pagine di fornitori all'ingrosso o dropshipping con prezzi in euro e pagine di negozi concorrenti italiani.
Se la domanda è solo organizzativa: entrambi delegate=false e queries vuoto.
Non autorizzare né proporre acquisti, pagamenti, pubblicazioni o contatti.`;

/** Fits the coordination into server limits: ≤2 agents, ≤3 queries in total (market first). */
export function normalizeCoordination(raw: z.infer<typeof coordinationSchema>, enabled: Record<string, boolean>) {
  let left: number = RESEARCH_LIMITS.queriesPerRequest;
  const take = (j: z.infer<typeof job>, on: boolean) => {
    const qs = on && j.delegate ? j.queries.map((q) => q.trim()).filter(Boolean).slice(0, left).map((q) => q.slice(0, 300)) : [];
    left -= qs.length;
    return { delegate: qs.length > 0, objective: j.objective.slice(0, 500), queries: qs };
  };
  const market = take(raw.market, enabled["market"] !== false);
  const product = take(raw.product, enabled["product"] !== false);
  const count = [market, product].filter((j) => j.delegate).length;
  if (count > ORCHESTRATION_LIMITS.agentsPerMessage) throw new Error("too many agents");
  return { market, product };
}

/** A saved market report for the same question within its validity window. */
export function reusableMarket(question: string, saved: SharedMarket[], now = new Date()) {
  const q = normalizeText(question);
  return saved.find((s) => normalizeText(s.question) === q && isFresh(s.date, "market", now)) ?? null;
}

export async function handleOwnerMessage(input: {
  state: BusinessState;
  message: string;
  runner: AgentRunner;
  marketStore: ResearchStore;
  productStore: SourcingStore;
  shared: { market: SharedMarket[]; opportunities: SharedOpportunity[] };
  search?: SearchCall;
  fallback: () => Promise<{ text: string }>;
}): Promise<{ text: string; researchId?: string; delegated: boolean }> {
  const { state, message, runner, shared } = input;
  const enabled = Object.fromEntries(state.agents.map((a) => [a.id, a.enabled]));
  const now = new Date();
  const freshMarket = shared.market.filter((m) => isFresh(m.date, "market", now));
  const r = await runner.model({
    name: "manager_coordination",
    instructions,
    input: JSON.stringify({
      oggi: now.toISOString().slice(0, 10),
      domanda: message,
      agentiAttivi: { market: enabled["market"] !== false, product: enabled["product"] !== false },
      rapportiMercatoValidi: freshMarket.slice(0, 5).map((m) => ({ domanda: m.question, sintesi: m.summary.slice(0, 400), data: m.date })),
      opportunitaSalvate: shared.opportunities.slice(0, 8),
    }),
    schema: coordinationJsonSchema as unknown as Record<string, unknown>,
  });
  const parsed = parseJson(r.text, coordinationSchema);
  if (!parsed.ok) {
    console.error(`Coordination validation failed: ${parsed.reason}`);
    throw new ManagerRequestError("Il Manager non ha restituito una decisione valida. Nessuna ricerca eseguita.");
  }
  const plan = normalizeCoordination(parsed.data, enabled);
  const reused = plan.market.delegate ? reusableMarket(message, shared.market, now) : null;
  if (reused) plan.market.delegate = false;
  if (!plan.market.delegate && !plan.product.delegate) {
    if (reused)
      return {
        delegated: false,
        text: `RICERCA DI MERCATO — RISULTATO GIÀ SALVATO\n\nRiutilizzo il rapporto del ${reused.date.slice(0, 10)} (valido 14 giorni), senza nuove ricerche.\n\nSINTESI\n${reused.summary}`,
      };
    const f = await input.fallback();
    return { delegated: false, text: f.text };
  }
  const parts: string[] = [];
  let researchId: string | undefined;
  const context = [
    ...(reused ? [`Rapporto di mercato del ${reused.date.slice(0, 10)}: ${reused.summary.slice(0, 600)}`] : []),
    ...freshMarket.filter((m) => m !== reused).slice(0, 2).map((m) => `Rapporto di mercato del ${m.date.slice(0, 10)} (${m.question}): ${m.summary.slice(0, 400)}`),
  ];
  if (plan.market.delegate) {
    const m = await runMarketResearch({
      state,
      message,
      model: (req) => runner.model(req, "market"),
      ...(input.search ? { search: input.search } : {}),
      store: input.marketStore,
      delegation: plan.market,
      guard: { checkStop: () => runner.checkStop("market") },
    });
    if (m.delegated) {
      parts.push(m.text);
      researchId = m.researchId;
      context.unshift(`Ricerca di mercato appena completata: ${m.text.split("\n\n")[1]?.slice(0, 800) ?? ""}`);
    }
  }
  if (plan.product.delegate) {
    try {
      const p = await runProductResearch({
        state,
        message,
        objective: plan.product.objective,
        queries: plan.product.queries,
        shared: context,
        model: (req) => runner.model(req, "product"),
        ...(input.search ? { search: input.search } : {}),
        store: input.productStore,
        guard: { checkStop: () => runner.checkStop("product") },
      });
      parts.push(p.text);
      researchId ??= p.researchId;
    } catch (e) {
      // Market results already saved stay visible; the product failure is stated, never simulated.
      if (!parts.length) throw e;
      parts.push(`PRODOTTI E FORNITORI — NON COMPLETATO\n${e instanceof ManagerRequestError ? e.message : "Errore imprevisto."}`);
    }
  }
  return { delegated: true, text: parts.join("\n\n━━━━━━━━━━\n\n"), ...(researchId ? { researchId } : {}) };
}
