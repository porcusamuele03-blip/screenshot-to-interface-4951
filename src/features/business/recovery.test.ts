import { describe, expect, it } from "vitest";
import { emptyState } from "./model";
import { ManagerRequestError } from "./manager.server";
import { MANAGER_LIMITS, normalizeManagerResponse } from "./manager";
import {
  DELEGATION_LIMITS,
  missingResearch,
  normalizeDelegation,
  rebuildResearchText,
  RESEARCH_LIMITS,
  type ResearchSource,
} from "./research";
import { runMarketResearch, type ModelCall, type ResearchStore } from "./research.server";

const EXCERPT = "Nel 2026 le torrefazioni specialty in Italia sono 188, secondo il censimento.";
const report = {
  summary: "Il comparto cresce.",
  findings: [
    {
      area: "concorrenza",
      kind: "verificato",
      claim: "188 torrefazioni specialty",
      sources: [1],
      quote: "le torrefazioni specialty in Italia sono 188",
      method: "",
    },
  ],
  unknowns: ["Prezzi al dettaglio"],
  limits: [],
};
const longDelegation = {
  delegate: true,
  objective: "o".repeat(900),
  queries: Array.from({ length: 6 }, (_, i) => `query ${i} ${"x".repeat(400)}`),
};
const model: ModelCall = async (req) => ({
  text: JSON.stringify(req.name === "manager_delegation" ? longDelegation : report),
  tokens: 1,
});
const search = async () => ({
  hits: [{ url: "https://example.org/a", title: "Censimento", publishedAt: null, excerpt: EXCERPT }],
  costUsd: 0.007,
});

function store(overrides: Partial<ResearchStore> = {}) {
  const log = { started: [] as string[][], failed: [] as string[], completed: [] as unknown[] };
  const saved: ResearchSource[] = [];
  const s: ResearchStore = {
    async start(q) {
      log.started.push(q);
      return { ok: true, id: "r1" };
    },
    async finishSearch() {
      return 0.007;
    },
    async saveSources(_id, src) {
      saved.push(...src);
    },
    async complete(_id, r) {
      log.completed.push(r);
    },
    async fail(_id, reason) {
      log.failed.push(reason);
    },
    async logAi() {},
    ...overrides,
  };
  return { s, log, saved };
}

describe("limits shared by prompt and server", () => {
  it("keeps only 3 queries and shortens long delegation texts instead of failing", async () => {
    const { s, log } = store();
    const out = await runMarketResearch({ state: emptyState(), message: "Concorrenza?", model, search, store: s });
    expect(out.delegated).toBe(true);
    expect(log.started[0]).toHaveLength(RESEARCH_LIMITS.queriesPerRequest);
    for (const q of log.started[0]!) expect(q.length).toBeLessThanOrEqual(DELEGATION_LIMITS.queryChars);
  });
  it("rejects a delegation without a boolean decision", () => {
    expect(normalizeDelegation({ queries: ["a"] }).ok).toBe(false);
  });
  it("trims an oversize Manager plan to the limits", () => {
    const agents = ["market", "product", "marketing", "sales", "support", "finance"];
    const out = normalizeManagerResponse({
      summary: "s".repeat(6000),
      verified: [],
      assumptions: [],
      unknowns: Array.from({ length: 14 }, (_, i) => `u${i}`),
      researchPlan: Array.from({ length: 9 }, () => ({
        title: "t",
        informationNeeded: "i",
        sourceRequired: "f",
        expectedOutput: "e",
      })),
      coordination: agents.map((agent) => ({ agent, contribution: "c", phase: "Fase successiva" })),
    });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.data.summary.length).toBeLessThanOrEqual(MANAGER_LIMITS.summaryChars);
    expect(out.data.unknowns).toHaveLength(MANAGER_LIMITS.unknowns);
    expect(out.data.researchPlan).toHaveLength(MANAGER_LIMITS.planSteps);
    expect(out.trimmed.length).toBeGreaterThan(0);
  });
  it("reports the precise reason when coordination misses agents", () => {
    const out = normalizeManagerResponse({
      summary: "s",
      verified: [],
      assumptions: [],
      unknowns: [],
      researchPlan: [{ title: "t", informationNeeded: "i", sourceRequired: "f", expectedOutput: "e" }],
      coordination: [],
    });
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.reason).toContain("coordination");
  });
});

describe("database write errors", () => {
  it("does not return a report when saving it fails", async () => {
    const { s, log } = store({
      async complete() {
        throw new ManagerRequestError("Il rapporto non è stato salvato.");
      },
    });
    await expect(
      runMarketResearch({ state: emptyState(), message: "Concorrenza?", model, search, store: s }),
    ).rejects.toThrow("non è stato salvato");
    expect(log.failed).toHaveLength(1);
  });
});

describe("recovery of completed reports", () => {
  it("rebuilds the same chat text from saved data without AI or Exa", async () => {
    const { s, log, saved } = store();
    const out = await runMarketResearch({ state: emptyState(), message: "Concorrenza?", model, search, store: s });
    if (!out.delegated) throw new Error("expected research");
    expect(rebuildResearchText(log.completed[0], saved)).toBe(out.text);
  });
  it("adds only reports missing from the chat", () => {
    const done = [
      { id: "a", question: "Domanda A" },
      { id: "b", question: "Domanda B" },
      { id: "c", question: "Domanda C" },
    ];
    const chat = [
      { role: "manager", text: "RICERCA DI MERCATO …", researchId: "a" },
      { role: "owner", text: "Domanda B" },
      { role: "manager", text: "RICERCA DI MERCATO …" },
    ];
    expect(missingResearch(done, chat).map((r) => r.id)).toEqual(["c"]);
  });
});
