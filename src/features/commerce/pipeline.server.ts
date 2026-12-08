import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import type { AgentId } from "@/features/agents/registry";
import type { AgentRunner } from "@/features/agents/runner.server";
import { ManagerRequestError } from "@/features/business/manager.server";
import { parseJson } from "@/features/business/research.server";
import type { Economics } from "@/features/business/economics";
import { metrics, stateSchema, type BusinessState } from "@/features/business/model";
import { pricesFresh } from "@/features/business/sourcing";
import { budgetPosition, sustainability, type BudgetPosition } from "@/features/business/treasury";
import { ADAPTERS, type ChannelAdapter, type ListingDraft } from "@/features/channels/adapters";
import {
  chooseChannels,
  normalizeFinance,
  normalizeMarketing,
  normalizeSupport,
  operationHash,
  PIPELINE_LIMITS,
  planNext,
  planWorkflow,
  priceStrategy,
  SPECIALISTS,
  type ApprovalKind,
  type ChannelRow,
  type NextAction,
  type SpecialistStep,
  type Step,
  TASK_STATUS,
} from "./pipeline";

type Db = SupabaseClient<Database>;
export type TaskRow = Pick<
  Database["public"]["Tables"]["agent_tasks"]["Row"],
  "id" | "workflow_id" | "step" | "agent" | "title" | "input" | "attempts" | "max_attempts"
>;
type Status = (typeof TASK_STATUS)[number];
type Result = Record<string, unknown>;
export type SavedApproval = {
  id: string;
  kind: string;
  status: string;
  amount: number | null;
  payload: Json;
  payload_hash: string;
  workflow_id: string | null;
};
export type NewApproval = {
  kind: ApprovalKind;
  title: string;
  payload: Result;
  amount: number | null;
};

export type TaskContext = {
  state: BusinessState;
  opportunity: {
    id: string;
    name: string;
    category: string;
    facts: Result;
    economics: Economics | null;
    pricesCheckedAt: string | null;
  } | null;
  channels: ChannelRow[];
  results: Partial<Record<Step, Result>>;
  approvals: SavedApproval[];
  position: BudgetPosition;
};

export type PipelineStore = {
  claim(): Promise<{ ok: true; task: TaskRow } | { ok: false; code: string }>;
  context(task: TaskRow): Promise<TaskContext>;
  addApprovals(task: TaskRow, list: (NewApproval & { hash: string })[]): Promise<void>;
  finish(
    task: TaskRow,
    patch: { status: Status; result?: Result; error?: string; refundAttempt?: boolean },
  ): Promise<void>;
  apply(task: TaskRow, next: NextAction): Promise<void>;
  consume(id: string, kind: ApprovalKind, hash: string): Promise<boolean>;
  log(kind: string, ref: string | null, detail: string): Promise<void>;
};

type Outcome = { status: Status; result: Result; approvals: NewApproval[] };

async function execute(
  task: TaskRow,
  ctx: TaskContext,
  runner: AgentRunner,
  store: PipelineStore,
  adapters: Record<string, ChannelAdapter>,
): Promise<Outcome> {
  const step = task.step as Step;
  const agent = task.agent as AgentId;
  const o = ctx.opportunity;
  const ask = async (s: SpecialistStep, input: unknown) => {
    const spec = SPECIALISTS[s];
    const r = await runner.model(
      {
        name: `agent_${s}`,
        instructions: spec.instructions,
        input: JSON.stringify(input),
        schema: spec.json,
      },
      agent,
    );
    const p = parseJson<unknown>(r.text, spec.schema);
    if (!p.ok) {
      console.error(`Agent validation failed [${s} ${task.id}]: ${p.reason}`);
      throw new ManagerRequestError(
        "L'agente ha restituito un risultato non valido. Nessun risultato è stato salvato.",
      );
    }
    return p.data;
  };
  const facts = o?.facts ?? {};
  const salePrice = (facts["salePrice"] as { value?: number | null } | undefined)?.value ?? null;
  const product = o && {
    nome: o.name,
    categoria: o.category,
    descrizione: facts["description"] ?? "",
    domanda: facts["demand"] ?? null,
    concorrenza: facts["competition"] ?? null,
  };
  const done = (result: Result, approvals: NewApproval[] = []): Outcome => ({
    status: "completata",
    result,
    approvals,
  });

  if (step === "verifica_economica" || step === "analisi_finanziaria") {
    const e = o?.economics ?? null;
    const s = o
      ? sustainability(e, ctx.position, o.pricesCheckedAt ? pricesFresh(o.pricesCheckedAt) : false)
      : null;
    const m = metrics(ctx.state);
    const numbers = {
      posizione: ctx.position,
      ricavi: m.revenue,
      costi: m.expenses,
      risultato: m.profit,
      economia: e && {
        calcolabile: e.calculable,
        mancanti: e.missing,
        margine: e.contribution,
        marginePct: e.marginPct,
        pareggio: e.breakEvenGross,
        marginePessimista: e.pessimisticContribution,
        capitaleIniziale: e.initialCapital,
      },
      verdetto: s?.verdict ?? "analisi generale",
      motivi: s?.reasons ?? [],
      avvisi: s?.warnings ?? [],
    };
    const commento = normalizeFinance(
      (await ask("verifica_economica", { prodotto: o?.name ?? null, ...numbers })) as Parameters<
        typeof normalizeFinance
      >[0],
    );
    return done({ ...numbers, commento });
  }
  if (step === "assistenza") {
    const message = String((task.input as Result)["messaggio"] ?? "").slice(0, 2000);
    const order = ctx.state.orders.find((x) => x.id === (task.input as Result)["ordine"]) ?? null;
    const c = normalizeSupport(
      (await ask("assistenza", {
        richiestaCliente: message,
        ordine: order ?? "non trovato nei registri",
      })) as Parameters<typeof normalizeSupport>[0],
    );
    const approvals: NewApproval[] = [
      {
        kind: "comunicazione",
        title: `Risposta al cliente${order ? ` · ordine ${order.id}` : ""}`,
        payload: { testo: c.risposta, ordine: order?.id ?? null },
        amount: null,
      },
    ];
    const refund = c.categoria === "reso" || c.categoria === "rimborso";
    if (refund && order)
      approvals.push({
        kind: "rimborso",
        title: `Rimborso ordine ${order.id}`,
        payload: { ordine: order.id, importo: order.total },
        amount: order.total,
      });
    return done(
      {
        ...c,
        ordine: order?.id ?? null,
        nota:
          refund && !order
            ? "Ordine non trovato nei registri: nessun rimborso proponibile."
            : "Nessun invio e nessun rimborso senza approvazione.",
      },
      approvals,
    );
  }
  if (!o) throw new ManagerRequestError("Opportunità non più disponibile per questa attività.");
  if (step === "scelta_canale") return done(chooseChannels(ctx.channels));
  const channels = (
    (ctx.results["scelta_canale"]?.["canali"] as
      { canale: string; stato: string; avviso: string }[] | undefined) ?? []
  ).filter((c) => adapters[c.canale]);
  const price = priceStrategy(o.economics, salePrice);

  if (step === "marketing") {
    const m = normalizeMarketing(
      (await ask("marketing", {
        prodotto: product,
        canali: channels.map((c) => c.canale),
        prezzo: price,
      })) as Parameters<typeof normalizeMarketing>[0],
    );
    return done(
      m,
      m.annunci.map((a) => ({
        kind: "campagna" as const,
        title: `Campagna ${a.canale} · ${o.name}`,
        payload: { ...a, prodotto: o.name },
        amount: a.budgetEuro,
      })),
    );
  }
  if (step === "inserzione") {
    if (!channels.length)
      throw new ManagerRequestError("Nessun canale compatibile per preparare l'inserzione.");
    const mk = ctx.results["marketing"] ?? {};
    const raw = (await ask("inserzione", {
      prodotto: product,
      marketing: { pubblico: mk["pubblico"], titoli: mk["titoli"], descrizione: mk["descrizione"] },
      canali: channels.map((c) => ({
        id: c.canale,
        nome: adapters[c.canale]!.name,
        titoloMax: adapters[c.canale]!.titleMax,
      })),
    })) as {
      inserzioni: {
        canale: string;
        titolo: string;
        descrizione: string;
        punti: string[];
        categoria: string;
      }[];
    };
    const drafts = channels.flatMap((c) => {
      const l = raw.inserzioni.find((x) => x.canale === c.canale);
      if (!l || !l.titolo.trim()) return [];
      const d = adapters[c.canale]!.prepare({
        channel: c.canale,
        title: l.titolo,
        description: l.descrizione,
        bullets: l.punti,
        category: l.categoria.slice(0, 120),
        priceGross: price.prezzo,
      });
      return [{ ...d, avviso: c.avviso }];
    });
    if (!drafts.length)
      throw new ManagerRequestError(
        "L'agente non ha prodotto inserzioni per i canali compatibili. Nessun risultato è stato salvato.",
      );
    return done(
      { inserzioni: drafts, prezzo: price },
      drafts.map(({ avviso: _a, ...d }) => ({
        kind: "pubblicazione" as const,
        title: `Pubblicare su ${adapters[d.channel]!.name}: ${d.title}`,
        payload: d,
        amount: null,
      })),
    );
  }
  if (step === "pubblicazione") {
    const mine = ctx.approvals.filter(
      (a) => a.kind === "pubblicazione" && a.workflow_id === task.workflow_id,
    );
    if (mine.some((a) => a.status === "in attesa"))
      return { status: "in attesa di approvazione", result: {}, approvals: [] };
    const approved = mine.filter((a) => a.status === "approvata");
    if (!approved.length)
      return {
        status: "annullata",
        result: { nota: "Nessuna pubblicazione approvata dal proprietario." },
        approvals: [],
      };
    const published: Result[] = [];
    const manual: string[] = [];
    for (const a of approved) {
      const d = a.payload as unknown as ListingDraft;
      const adapter = adapters[d.channel];
      if (!adapter?.publish) {
        manual.push(d.channel);
        continue;
      }
      // The approval is spent atomically, for this exact listing, before anything leaves the server.
      const hash = await operationHash("pubblicazione", d);
      await runner.checkStop(agent);
      if (hash !== a.payload_hash || !(await store.consume(a.id, "pubblicazione", hash))) {
        await store.log(
          "approvazione rifiutata dal server",
          a.id,
          "L'approvazione non corrisponde all'operazione o è già stata utilizzata.",
        );
        continue;
      }
      published.push({ canale: d.channel, ...(await adapter.publish(d)) });
    }
    return {
      status: published.length ? "completata" : "non eseguibile",
      result: {
        pubblicate: published.length ? published : null,
        daPubblicareManualmente: manual,
        nota: manual.length
          ? "Canali non collegati: nessuna pubblicazione eseguita. Esporta l'inserzione e pubblicala manualmente."
          : "",
      },
      approvals: [],
    };
  }
  if (step === "monitoraggio") {
    const orders = ctx.state.orders.filter((x) => x.product === o.name);
    return done({
      ordiniRegistrati: orders.length,
      ricavi: orders.reduce((s, x) => s + x.total, 0),
      nota: "Dati dai registri interni: nessun canale è sincronizzato.",
    });
  }
  throw new ManagerRequestError(`Attività non riconosciuta: ${task.step}.`);
}

/** One distinct execution: claims one task, runs it under the common engine's quotas and stop checks, saves, plans next. */
export async function runNextTask(input: {
  store: PipelineStore;
  runner: AgentRunner;
  adapters?: Record<string, ChannelAdapter>;
}) {
  const { store, runner } = input;
  const c = await store.claim();
  if (!c.ok) return { ran: false as const, code: c.code };
  const task = c.task;
  try {
    await runner.checkStop(task.agent as AgentId);
    const out = await execute(
      task,
      await store.context(task),
      runner,
      store,
      input.adapters ?? ADAPTERS,
    );
    await runner.checkStop(task.agent as AgentId);
    if (out.approvals.length)
      await store.addApprovals(
        task,
        await Promise.all(
          out.approvals.map(async (a) => ({ ...a, hash: await operationHash(a.kind, a.payload) })),
        ),
      );
    const waiting = out.status === "in attesa di approvazione";
    await store.finish(task, {
      status: out.status,
      ...(waiting ? { refundAttempt: true } : { result: out.result }),
    });
    if (task.workflow_id && !waiting)
      await store.apply(task, planNext(task.step as Step, out.result));
    await store.log("attività", task.id, `${task.title}: ${out.status}`);
    return { ran: true as const, title: task.title, status: out.status };
  } catch (e) {
    const known = e instanceof ManagerRequestError;
    const error = known ? e.message : "Errore imprevisto durante l'esecuzione.";
    if (!known)
      console.error(`Task ${task.id} failed: ${e instanceof Error ? e.message : String(e)}`);
    // Nothing was sent (stop, suspended agent, quota): the attempt is not consumed. Otherwise attempts stay limited.
    const refundAttempt = known && runner.callsUsed === 0;
    const status: Status =
      refundAttempt || task.attempts < task.max_attempts ? "in coda" : "non riuscita";
    try {
      await store.finish(task, { status, error, refundAttempt });
      await store.log("errore", task.id, `${task.title}: ${error}`);
    } catch (f) {
      console.error(
        `Task ${task.id} failure not recorded: ${f instanceof Error ? f.message : String(f)}`,
      );
    }
    return { ran: true as const, title: task.title, status, error };
  }
}

const must = (error: { message: string } | null, what: string) => {
  if (error) throw new Error(`DB write failed [${what}]: ${error.message}`);
};

export async function loadState(db: Db, ownerId: string) {
  const { data, error } = await db
    .from("businesses")
    .select("id,state")
    .eq("owner_id", ownerId)
    .maybeSingle();
  const parsed = stateSchema.safeParse(data?.state);
  if (error || !data || !parsed.success)
    throw new ManagerRequestError("Spazio aziendale non disponibile.");
  return { businessId: data.id, state: parsed.data };
}

export async function loadPosition(db: Db, ownerId: string, state: BusinessState) {
  const now = new Date();
  const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const [usage, approvals] = await Promise.all([
    db
      .from("api_usage")
      .select("provider,cost_eur,status")
      .eq("owner_id", ownerId)
      .gte("created_at", month),
    db
      .from("operation_approvals")
      .select("id,kind,status,amount,payload,payload_hash,workflow_id")
      .eq("owner_id", ownerId)
      .order("created_at", { ascending: false })
      .limit(200),
  ]);
  if (usage.error || approvals.error)
    throw new ManagerRequestError("Dati di budget non disponibili: operazione non eseguita.");
  const rows = usage.data ?? [];
  const list: SavedApproval[] = (approvals.data ?? []).map((a) => ({
    ...a,
    amount: a.amount === null ? null : Number(a.amount),
  }));
  return {
    approvals: list,
    position: budgetPosition({
      declaredBudget: state.settings.commerce.budget,
      ledger: state.ledger,
      approvals: list,
      aiCallsMonth: rows.filter((r) => r.provider === "ai_gateway").length,
      exaEurMonth: rows
        .filter((r) => r.provider === "exa" && r.status !== "reserved")
        .reduce((s, r) => s + Number(r.cost_eur), 0),
    }),
  };
}

/** Database-backed store. Privileged client: use only after the caller (owner or cron) was verified. */
export function databasePipelineStore(db: Db, ownerId: string): PipelineStore {
  return {
    async claim() {
      const { data, error } = await db.rpc("claim_agent_task", { p_owner: ownerId });
      if (error) {
        console.error(`claim_agent_task failed: ${error.message}`);
        return { ok: false, code: "error" };
      }
      const r = data as { ok: boolean; code?: string; task?: TaskRow };
      return r.ok && r.task ? { ok: true, task: r.task } : { ok: false, code: r.code ?? "error" };
    },
    async context(task) {
      const { state } = await loadState(db, ownerId);
      const id = (task.input as Result | null)?.["opportunityId"];
      const [opp, ch, prior, pos] = await Promise.all([
        typeof id === "string"
          ? db
              .from("product_opportunities")
              .select("id,name,category,facts,economics,prices_checked_at")
              .eq("id", id)
              .eq("owner_id", ownerId)
              .maybeSingle()
          : null,
        typeof id === "string"
          ? db
              .from("channel_assessments")
              .select("channel,status,reason,technical_status,economics")
              .eq("opportunity_id", id)
              .eq("owner_id", ownerId)
          : null,
        task.workflow_id
          ? db
              .from("agent_tasks")
              .select("step,result")
              .eq("workflow_id", task.workflow_id)
              .eq("owner_id", ownerId)
              .eq("status", "completata")
          : null,
        loadPosition(db, ownerId, state),
      ]);
      if (opp?.error || ch?.error || prior?.error)
        throw new ManagerRequestError(
          "Dati dell'attività non disponibili. Nessuna chiamata AI eseguita.",
        );
      const o = opp?.data;
      return {
        state,
        opportunity: o
          ? {
              id: o.id,
              name: o.name,
              category: o.category,
              facts: o.facts as Result,
              economics: o.economics as unknown as Economics,
              pricesCheckedAt: o.prices_checked_at,
            }
          : null,
        channels: (ch?.data ?? []).map((c) => ({
          ...c,
          economics: c.economics as unknown as Economics,
        })),
        results: Object.fromEntries(
          (prior?.data ?? []).map((t) => [t.step, (t.result ?? {}) as Result]),
        ),
        ...pos,
      };
    },
    async addApprovals(task, list) {
      const { businessId } = await loadState(db, ownerId);
      const { error } = await db.from("operation_approvals").upsert(
        list.map((a) => ({
          owner_id: ownerId,
          business_id: businessId,
          task_id: task.id,
          workflow_id: task.workflow_id,
          kind: a.kind,
          title: a.title.slice(0, 200),
          payload: a.payload as NonNullable<Json>,
          payload_hash: a.hash,
          amount: a.amount,
        })),
        { onConflict: "task_id,kind,payload_hash", ignoreDuplicates: true },
      );
      must(error, `approvals ${task.id}`);
    },
    async finish(task, p) {
      const terminal = p.status !== "in coda" && p.status !== "in attesa di approvazione";
      const { error } = await db
        .from("agent_tasks")
        .update({
          status: p.status,
          locked_at: null,
          error: p.error ?? null,
          ...(p.result ? { result: p.result as Json } : {}),
          ...(terminal ? { completed_at: new Date().toISOString() } : {}),
          ...(p.refundAttempt ? { attempts: Math.max(0, task.attempts - 1) } : {}),
          // A failed paid attempt is never retried at once: the next try waits for a later run.
          ...(p.status === "in coda" && !p.refundAttempt
            ? { scheduled_at: new Date(Date.now() + 3_600_000).toISOString() }
            : {}),
        })
        .eq("id", task.id)
        .eq("owner_id", ownerId);
      must(error, `finish ${task.id}`);
    },
    async apply(task, next) {
      if (!task.workflow_id) return;
      const tasks = () => db.from("agent_tasks");
      if (next.cancelRest)
        must(
          (
            await tasks()
              .update({ status: "annullata", error: next.reason ?? null })
              .eq("workflow_id", task.workflow_id)
              .eq("owner_id", ownerId)
              .in("status", ["in coda", "in attesa di approvazione"])
          ).error,
          "cancel rest",
        );
      if (next.set)
        must(
          (
            await tasks()
              .update({ status: next.set.status })
              .eq("workflow_id", task.workflow_id)
              .eq("owner_id", ownerId)
              .eq("step", next.set.step)
              .in("status", ["in coda", "in attesa di approvazione"])
          ).error,
          "set step",
        );
      if (next.workflow)
        must(
          (
            await db
              .from("workflows")
              .update({ status: next.workflow, updated_at: new Date().toISOString() })
              .eq("id", task.workflow_id)
              .eq("owner_id", ownerId)
          ).error,
          "workflow status",
        );
    },
    async consume(id, kind, hash) {
      const { data, error } = await db.rpc("consume_operation_approval", {
        p_owner: ownerId,
        p_id: id,
        p_kind: kind,
        p_hash: hash,
      });
      if (error) console.error(`consume_operation_approval failed: ${error.message}`);
      return !error && data === true;
    },
    async log(kind, ref, detail) {
      const { error } = await db
        .from("operation_log")
        .insert({ owner_id: ownerId, kind, ref, detail: detail.slice(0, 500) });
      if (error) console.error(`DB write failed [operation_log]: ${error.message}`);
    },
  };
}

/** The Manager opens the commercial process for one saved opportunity; saved research is reused, never repeated. */
export async function startWorkflow(db: Db, ownerId: string, opportunityId: string) {
  const { businessId, state } = await loadState(db, ownerId);
  if (state.settings.stopped)
    throw new ManagerRequestError("Arresto di emergenza attivo: nessun processo avviato.");
  const { data: o, error } = await db
    .from("product_opportunities")
    .select("id,name,status,research_id,opportunity_offers(source_url,suppliers(name))")
    .eq("id", opportunityId)
    .eq("owner_id", ownerId)
    .maybeSingle();
  if (error || !o) throw new ManagerRequestError("Opportunità non trovata.");
  // Only an opportunity the owner selected enters the process: the Manager never promotes one by itself.
  if (o.status !== "selezionata") throw new ManagerRequestError("Seleziona prima l'opportunità: il processo parte solo da una tua scelta.");
  const wf = await db
    .from("workflows")
    .insert({ owner_id: ownerId, business_id: businessId, opportunity_id: o.id, title: o.name })
    .select("id")
    .single();
  if (wf.error?.code === "23505")
    throw new ManagerRequestError("Il processo commerciale per questa opportunità è già avviato.");
  if (wf.error || !wf.data) throw new Error(`DB write failed [workflow]: ${wf.error?.message}`);
  const plan = planWorkflow(
    {
      id: o.id,
      name: o.name,
      researchId: o.research_id,
      supplier: o.opportunity_offers[0]?.suppliers?.name ?? "",
      sources: [...new Set(o.opportunity_offers.map((x) => x.source_url))].slice(0, 12),
    },
    () => crypto.randomUUID(),
  );
  const now = new Date().toISOString();
  const ins = await db
    .from("agent_tasks")
    .insert(
      plan.map((t) => ({
        ...t,
        input: t.input as NonNullable<Json>,
        result: t.result as Json,
        owner_id: ownerId,
        business_id: businessId,
        workflow_id: wf.data.id,
        max_attempts: PIPELINE_LIMITS.maxAttempts,
        ...(t.status === "completata" ? { completed_at: now } : {}),
      })),
    );
  if (ins.error) {
    await db.from("workflows").update({ status: "interrotto" }).eq("id", wf.data.id);
    throw new Error(`DB write failed [workflow tasks]: ${ins.error.message}`);
  }
  await db
    .from("operation_log")
    .insert({
      owner_id: ownerId,
      kind: "processo",
      ref: wf.data.id,
      detail: `Processo commerciale avviato: ${o.name}`,
    });
  return wf.data.id;
}

/** One controlled tick for one owner. With autoplan the Manager first opens processes for opportunities the owner selected. */
export async function runOwnerTick(db: Db, ownerId: string, opts: { autoplan: boolean }) {
  const { AgentRunner, databaseRunnerDeps } = await import("@/features/agents/runner.server");
  const { createRawModel } = await import("@/features/agents/provider.server");
  if (opts.autoplan) {
    const [sel, wfs] = await Promise.all([
      db
        .from("product_opportunities")
        .select("id")
        .eq("owner_id", ownerId)
        .eq("status", "selezionata")
        .limit(20),
      db
        .from("workflows")
        .select("opportunity_id")
        .eq("owner_id", ownerId)
        .neq("status", "interrotto"),
    ]);
    const has = new Set((wfs.data ?? []).map((w) => w.opportunity_id));
    const next = (sel.data ?? []).find((o) => !has.has(o.id));
    if (next && !sel.error && !wfs.error)
      try {
        await startWorkflow(db, ownerId, next.id);
      } catch (e) {
        console.error(`Autoplan skipped: ${e instanceof Error ? e.message : String(e)}`);
      }
  }
  const runner = new AgentRunner(await databaseRunnerDeps(ownerId, await createRawModel()));
  return runNextTask({ store: databasePipelineStore(db, ownerId), runner });
}

/** Owner decision on one exact operation. Server-side gates: stop, verified sustainability, real availability, operation limit. */
export async function decideOperation(db: Db, ownerId: string, id: string, approved: boolean) {
  const { state } = await loadState(db, ownerId);
  const { data: a, error } = await db
    .from("operation_approvals")
    .select("id,kind,amount,status,workflow_id,title")
    .eq("id", id)
    .eq("owner_id", ownerId)
    .maybeSingle();
  if (error || !a) throw new ManagerRequestError("Approvazione non trovata.");
  if (a.status !== "in attesa")
    throw new ManagerRequestError("Questa approvazione è già stata decisa.");
  if (approved) {
    if (state.settings.stopped)
      throw new ManagerRequestError("Arresto di emergenza attivo: approvazione bloccata.");
    const amount = Number(a.amount ?? 0);
    if (a.kind === "pubblicazione") {
      const { data: fin } = await db
        .from("agent_tasks")
        .select("result")
        .eq("workflow_id", a.workflow_id ?? "")
        .eq("owner_id", ownerId)
        .eq("step", "verifica_economica")
        .eq("status", "completata")
        .maybeSingle();
      if ((fin?.result as Result | null)?.["verdetto"] !== "sostenibile")
        throw new ManagerRequestError(
          "Non approvabile: la sostenibilità economica di questa operazione non è verificata.",
        );
    }
    if (a.kind === "acquisto" || a.kind === "rimborso") {
      const { position } = await loadPosition(db, ownerId, state);
      if (amount > position.available)
        throw new ManagerRequestError(
          `Non approvabile: ${amount.toFixed(2)} € superano la disponibilità reale di ${position.available.toFixed(2)} €.`,
        );
    }
    if (a.kind === "campagna" && amount > state.settings.operationLimit)
      throw new ManagerRequestError(
        `Non approvabile: ${amount.toFixed(2)} € superano il limite per operazione (${state.settings.operationLimit.toFixed(2)} €).`,
      );
  }
  const up = await db
    .from("operation_approvals")
    .update({ status: approved ? "approvata" : "rifiutata", decided_at: new Date().toISOString() })
    .eq("id", id)
    .eq("owner_id", ownerId)
    .eq("status", "in attesa")
    .select("id");
  if (up.error || !up.data?.length)
    throw new ManagerRequestError("Decisione non salvata. Riprova.");
  if (a.kind === "pubblicazione" && a.workflow_id) {
    const left = await db
      .from("operation_approvals")
      .select("id", { count: "exact", head: true })
      .eq("workflow_id", a.workflow_id)
      .eq("kind", "pubblicazione")
      .eq("status", "in attesa");
    if (!left.error && !left.count)
      await db
        .from("agent_tasks")
        .update({ status: "in coda" })
        .eq("workflow_id", a.workflow_id)
        .eq("owner_id", ownerId)
        .eq("step", "pubblicazione")
        .eq("status", "in attesa di approvazione");
  }
  await db
    .from("operation_log")
    .insert({
      owner_id: ownerId,
      kind: "approvazione",
      ref: id,
      detail: `${a.title}: ${approved ? "approvata" : "rifiutata"} dal proprietario`,
    });
}
