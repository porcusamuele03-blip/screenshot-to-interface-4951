import { describe, expect, it } from "vitest";
import { AgentRunner, type RunnerDeps } from "./runner.server";
import { handleOwnerMessage, normalizeCoordination, reusableMarket } from "./orchestrate.server";
import { emptyState } from "@/features/business/model";
import { ManagerRequestError } from "@/features/business/manager.server";
import type { ResearchStore } from "@/features/business/research.server";
import type { SourcingStore } from "@/features/business/sourcing.server";

function deps(over: Partial<RunnerDeps> & { stopAfter?: number; quota?: string } = {}) {
  const log = { reserved: 0, finished: [] as boolean[], reads: 0 };
  const d: RunnerDeps = {
    async reserveAi() {
      log.reserved++;
      return over.quota ? { ok: false, code: over.quota } : { ok: true, id: `u${log.reserved}` };
    },
    async finishAi(_id, r) {
      log.finished.push(r.ok);
    },
    async readControls() {
      log.reads++;
      return { stopped: over.stopAfter !== undefined && log.reads > over.stopAfter, enabled: {} };
    },
    model: over.model ?? (async () => ({ text: "{}", tokens: 1 })),
  };
  return { d, log };
}

const store = (log: string[]): SourcingStore & ResearchStore => ({
  async start() {
    log.push("start");
    return { ok: true, id: `r${log.length}` };
  },
  async finishSearch() {
    return 0.01;
  },
  async saveSources() {},
  async complete() {
    log.push("complete");
  },
  async fail(_id, reason) {
    log.push(`fail:${reason}`);
  },
  async logAi() {},
  async saveOpportunities() {
    log.push("saveOpportunities");
  },
});

describe("agent engine", () => {
  it("caps AI calls per message at 4 and records every executed call", async () => {
    const { d, log } = deps();
    const r = new AgentRunner(d);
    const req = { name: "x", instructions: "", input: "", schema: {} };
    for (let i = 0; i < 4; i++) await r.model(req);
    await expect(r.model(req)).rejects.toThrow(/4 chiamate AI/);
    expect(log.reserved).toBe(4);
  });
  it("refuses calls when the server quota is exhausted", async () => {
    const { d } = deps({ quota: "ai_daily" });
    await expect(new AgentRunner(d).model({ name: "x", instructions: "", input: "", schema: {} })).rejects.toThrow(/giornaliero/);
  });
  it("a failed call stays recorded as executed (failed)", async () => {
    const { d, log } = deps({ model: async () => { throw new Error("timeout"); } });
    await expect(new AgentRunner(d).model({ name: "x", instructions: "", input: "", schema: {} })).rejects.toThrow();
    expect(log.finished).toEqual([false]);
  });
});

describe("coordination", () => {
  it("limits to 3 queries in total and skips disabled agents", () => {
    const j = (n: number) => ({ delegate: true, objective: "o", queries: Array.from({ length: n }, (_, i) => `q${i}`) });
    const p = normalizeCoordination({ market: j(2), product: j(3) }, {});
    expect(p.market.queries).toHaveLength(2);
    expect(p.product.queries).toHaveLength(1);
    const off = normalizeCoordination({ market: j(2), product: j(3) }, { product: false });
    expect(off.product.delegate).toBe(false);
  });
  it("reuses market reports within 14 days only", () => {
    const now = new Date("2026-12-06T12:00:00Z");
    const saved = [{ id: "a", question: "Domanda X", summary: "s", date: "2026-11-30T00:00:00Z" }];
    expect(reusableMarket("domanda x", saved, now)?.id).toBe("a");
    expect(reusableMarket("domanda x", [{ ...saved[0]!, date: "2026-11-01T00:00:00Z" }], now)).toBeNull();
  });

  const coordination = (market: boolean, product: boolean) =>
    JSON.stringify({
      market: { delegate: market, objective: "m", queries: market ? ["mercato lampade led 2026"] : [] },
      product: { delegate: product, objective: "p", queries: product ? ["fornitori ingrosso lampade led prezzo euro"] : [] },
    });

  it("emergency stop during execution blocks the next external call and any save", async () => {
    // Controls: read #1 before coordination call (ok), then stop.
    const { d } = deps({ stopAfter: 1, model: async () => ({ text: coordination(false, true), tokens: 1 }) });
    const log: string[] = [];
    const state = emptyState();
    let searched = 0;
    await expect(
      handleOwnerMessage({
        state,
        message: "Trova prodotti",
        runner: new AgentRunner(d),
        marketStore: store(log),
        productStore: store(log),
        shared: { market: [], opportunities: [] },
        search: async () => {
          searched++;
          return { hits: [], costUsd: 0 };
        },
        fallback: async () => ({ text: "piano" }),
      }),
    ).rejects.toBeInstanceOf(ManagerRequestError);
    expect(searched).toBe(0);
    expect(log).not.toContain("complete");
    expect(log).not.toContain("saveOpportunities");
  });

  it("falls back to the Manager plan when no agent is needed", async () => {
    const { d } = deps({ model: async () => ({ text: coordination(false, false), tokens: 1 }) });
    const r = await handleOwnerMessage({
      state: emptyState(),
      message: "Organizza la settimana",
      runner: new AgentRunner(d),
      marketStore: store([]),
      productStore: store([]),
      shared: { market: [], opportunities: [] },
      fallback: async () => ({ text: "PIANO" }),
    });
    expect(r).toMatchObject({ delegated: false, text: "PIANO" });
  });

  it("delegates to the product agent and saves verified opportunities", async () => {
    const extraction = JSON.stringify({
      summary: "Una lampada documentata.",
      unknowns: [],
      limits: [],
      products: [],
    });
    let call = 0;
    const { d } = deps({ model: async () => ({ text: call++ === 0 ? coordination(false, true) : extraction, tokens: 1 }) });
    const log: string[] = [];
    const r = await handleOwnerMessage({
      state: emptyState(),
      message: "Trova prodotti",
      runner: new AgentRunner(d),
      marketStore: store(log),
      productStore: store(log),
      shared: { market: [], opportunities: [] },
      search: async () => ({ hits: [{ url: "https://x.example", title: "x", publishedAt: null, excerpt: "testo" }], costUsd: 0.007 }),
      fallback: async () => ({ text: "" }),
    });
    expect(r.delegated).toBe(true);
    expect(r.text.startsWith("PRODOTTI E FORNITORI")).toBe(true);
    expect(log).toEqual(["start", "saveOpportunities", "complete"]);
  });
});
