import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import type { AgentId } from "@/features/agents/registry";
import type { AgentRunner } from "@/features/agents/runner.server";
import { ManagerRequestError } from "@/features/business/manager.server";
import { parseJson } from "@/features/business/research.server";
import { known, missing, type Economics, type Input } from "@/features/business/economics";
import { recomputeWithManual, type ManualInputs } from "@/features/business/manual";
import type { SupplierType } from "@/features/channels/types";
import { metrics, stateSchema, type BusinessState } from "@/features/business/model";
import { pricesFresh } from "@/features/business/sourcing";
import { budgetPosition, sustainability, type BudgetPosition } from "@/features/business/treasury";
import { ADAPTERS, type ChannelAdapter, type ListingDraft } from "@/features/channels/adapters";
import { planAutonomy, recommendations, type AutoOpportunity } from "./autonomy";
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
  /** The record of one authorised external listing: one per approval, so a retry reconciles instead of duplicating. */
  listing(approvalId: string): Promise<{ status: string; externalId: string | null } | null>;
  openListing(task: TaskRow, a: SavedApproval, d: ListingDraft, key: string): Promise<void>;
  saveListing(
    approvalId: string,
    patch: { status: ListingStatus; externalId?: string; url?: string; error?: string },
  ): Promise<void>;
  log(kind: string, ref: string | null, detail: string): Promise<void>;
};

type Outcome = { status: Status; result: Result; approvals: NewApproval[] };
export type ListingStatus = "in corso" | "pubblicata" | "da riconciliare" | "non riuscita";
/** An external call was sent: the attempt is never refunded, even when no AI call was made. */
export class ExternalOperationError extends ManagerRequestError {}
export type AutonomousResearch = (message: string) => Promise<Result>;
export const listingKey = (approvalId: string) =>
  `aie-${approvalId.replace(/-/g, "").slice(0, 20)}`;

/** Re-check right before an external listing: channel rules, fresh prices, real sustainability, price above break-even. */
export function publicationGate(
  d: ListingDraft,
  ctx: Pick<TaskContext, "channels" | "position" | "opportunity" | "state">,
  adapter: ChannelAdapter,
): string | null {
  const ch = ctx.channels.find((c) => c.channel === d.channel);
  if (!ch || ch.status === "escluso") return "Canale escluso per questo modello commerciale.";
  if (ch.status !== "ammesso" && !ctx.state.settings.confirmedChannels.includes(d.channel))
    return "Regole del canale da verificare: conferma di averle verificate nelle integrazioni, oppure pubblica manualmente.";
  const o = ctx.opportunity;
  if (!o?.pricesCheckedAt || !pricesFresh(o.pricesCheckedAt))
    return "Prezzi e disponibilità più vecchi di 48 ore: riverificali prima di pubblicare.";
  const s = sustainability(ch.economics, ctx.position, true);
  if (s.verdict !== "sostenibile") return `Sostenibilità ${s.verdict}: ${s.reasons.join(" ")}`;
  if (d.priceGross === null || d.priceGross <= (ch.economics.breakEvenGross ?? Infinity))
    return "Prezzo assente o non superiore al pareggio del canale.";
  return adapter.precheck?.(d) ?? null;
}

async function execute(
  task: TaskRow,
  ctx: TaskContext,
  runner: AgentRunner,
  store: PipelineStore,
  adapters: Record<string, ChannelAdapter>,
  research?: AutonomousResearch,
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
  if (step === "ricerca_autonoma") {
    if (!research)
      throw new ManagerRequestError("Ricerca autonoma non disponibile in questa esecuzione.");
    return done(await research(String((task.input as Result)["messaggio"] ?? "").slice(0, 1200)));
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
    const open = mine.filter((a) => a.status === "approvata" || a.status === "utilizzata");
    if (!mine.some((a) => a.status === "approvata") && !open.length)
      return {
        status: "annullata",
        result: { nota: "Nessuna pubblicazione approvata dal proprietario." },
        approvals: [],
      };
    const published: Result[] = [];
    const manual: string[] = [];
    const blocked: Result[] = [];
    const uncertain: string[] = [];
    for (const a of open) {
      const d = a.payload as unknown as ListingDraft;
      const adapter = adapters[d.channel];
      const fresh = a.status === "approvata";
      if (!adapter?.publish) {
        if (fresh) manual.push(d.channel);
        continue;
      }
      const row = await store.listing(a.id);
      if (row?.status === "pubblicata") {
        published.push({ canale: d.channel, externalId: row.externalId });
        continue;
      }
      // A spent approval continues only the operation it already authorised and recorded.
      if (!fresh && !row) continue;
      const key = listingKey(a.id);
      if (fresh) {
        const hash = await operationHash("pubblicazione", d);
        if (hash !== a.payload_hash) {
          await store.log(
            "approvazione rifiutata dal server",
            a.id,
            "L'approvazione non corrisponde all'operazione o è già stata utilizzata.",
          );
          continue;
        }
        const reason = publicationGate(d, ctx, adapter);
        if (reason) {
          blocked.push({ canale: d.channel, motivo: reason });
          continue;
        }
        // The approval is spent atomically, for this exact listing, before anything leaves the server.
        await runner.checkStop(agent);
        if (!row) await store.openListing(task, a, d, key);
        if (!(await store.consume(a.id, "pubblicazione", hash))) {
          await store.saveListing(a.id, {
            status: "non riuscita",
            error: "Approvazione non valida.",
          });
          await store.log(
            "approvazione rifiutata dal server",
            a.id,
            "L'approvazione non corrisponde all'operazione o è già stata utilizzata.",
          );
          continue;
        }
      }
      await runner.checkStop(agent);
      try {
        const r = await adapter.publish(d, key);
        await store.saveListing(a.id, { status: "pubblicata", ...r });
        await store.log("pubblicazione", a.id, `${adapter.name}: inserzione ${r.externalId}`);
        published.push({ canale: d.channel, ...r });
      } catch (e) {
        // Timeout, network error or refusal after the approval was spent: never repeated blindly.
        const error = e instanceof Error ? e.message : "errore sconosciuto";
        await store.saveListing(a.id, { status: "da riconciliare", error });
        await store.log("esito incerto", a.id, `${adapter.name}: ${error}`);
        uncertain.push(adapter.name);
      }
    }
    if (uncertain.length)
      throw new ExternalOperationError(
        `Esito non confermato su ${uncertain.join(", ")}: al prossimo tentativo l'inserzione viene riconciliata con il canale, senza duplicati.`,
      );
    return {
      status: published.length ? "completata" : "non eseguibile",
      result: {
        pubblicate: published.length ? published : null,
        daPubblicareManualmente: manual,
        bloccate: blocked,
        nota: manual.length
          ? "Canali non collegati: nessuna pubblicazione eseguita. Esporta l'inserzione e pubblicala manualmente."
          : blocked.length
            ? "Pubblicazione bloccata dai controlli finali: l'approvazione non è stata utilizzata."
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
  research?: AutonomousResearch;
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
      input.research,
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
    const refundAttempt = known && runner.callsUsed === 0 && !(e instanceof ExternalOperationError);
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
    async listing(approvalId) {
      const { data, error } = await db
        .from("channel_listings")
        .select("status,external_id")
        .eq("approval_id", approvalId)
        .eq("owner_id", ownerId)
        .maybeSingle();
      must(error, `listing read ${approvalId}`);
      return data ? { status: data.status, externalId: data.external_id } : null;
    },
    async openListing(task, a, d, key) {
      const { businessId } = await loadState(db, ownerId);
      const { error } = await db.from("channel_listings").insert({
        owner_id: ownerId,
        business_id: businessId,
        workflow_id: task.workflow_id,
        approval_id: a.id,
        channel: d.channel,
        idempotency_key: key,
        title: d.title.slice(0, 200),
        price: d.priceGross,
      });
      must(error, `listing open ${a.id}`);
    },
    async saveListing(approvalId, p) {
      const { error } = await db
        .from("channel_listings")
        .update({
          status: p.status,
          error: p.error?.slice(0, 500) ?? null,
          updated_at: new Date().toISOString(),
          ...(p.externalId ? { external_id: p.externalId } : {}),
          ...(p.url ? { url: p.url } : {}),
        })
        .eq("approval_id", approvalId)
        .eq("owner_id", ownerId);
      must(error, `listing save ${approvalId}`);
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
  if (o.status !== "selezionata")
    throw new ManagerRequestError(
      "Seleziona prima l'opportunità: il processo parte solo da una tua scelta.",
    );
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
  const ins = await db.from("agent_tasks").insert(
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
  await db.from("operation_log").insert({
    owner_id: ownerId,
    kind: "processo",
    ref: wf.data.id,
    detail: `Processo commerciale avviato: ${o.name}`,
  });
  return wf.data.id;
}

async function loadAutoOpportunities(db: Db, ownerId: string): Promise<AutoOpportunity[]> {
  const { data, error } = await db
    .from("product_opportunities")
    .select(
      "id,name,status,classification,potential_score,reliability_score,prices_checked_at,economics",
    )
    .eq("owner_id", ownerId)
    .order("created_at", { ascending: false })
    .limit(30);
  if (error) throw new Error(`opportunities read failed: ${error.message}`);
  return (data ?? []).map((o) => ({
    id: o.id,
    name: o.name,
    status: o.status,
    classification: o.classification,
    potential: o.potential_score,
    reliability: o.reliability_score,
    pricesCheckedAt: o.prices_checked_at,
    missing: (o.economics as { missing?: string[] } | null)?.missing ?? [],
  }));
}

/**
 * The Manager plans the next autonomous research (new opportunities, alternative suppliers, re-evaluation)
 * on the persistent queue. No product has to be selected first; nothing commercial is started.
 */
export async function queueAutonomousResearch(db: Db, ownerId: string, force: boolean) {
  const { businessId, state } = await loadState(db, ownerId);
  if (state.settings.stopped)
    throw new ManagerRequestError("Arresto di emergenza attivo: nessuna ricerca pianificata.");
  const past = await db
    .from("agent_tasks")
    .select("dedupe_key,created_at,status")
    .eq("owner_id", ownerId)
    .eq("step", "ricerca_autonoma")
    .order("created_at", { ascending: false })
    .limit(200);
  if (past.error) throw new Error(`autonomy read failed: ${past.error.message}`);
  const rows = past.data ?? [];
  if (rows.some((r) => r.status === "in coda" || r.status === "in corso"))
    return { queued: false as const, reason: "Una ricerca autonoma è già in coda." };
  const plan = planAutonomy({
    now: new Date(),
    everyDays: state.settings.researchEveryDays,
    lastRunAt: rows[0]?.created_at ?? null,
    force,
    objective: state.settings.objective,
    model: state.settings.commerce.model,
    budget: state.settings.commerce.budget,
    opportunities: await loadAutoOpportunities(db, ownerId),
    usedKeys: rows
      .filter((r) => r.status !== "annullata" && r.status !== "non riuscita")
      .map((r) => r.dedupe_key),
  });
  if (!plan)
    return {
      queued: false as const,
      reason: "Nessuna nuova ricerca necessaria in questo periodo.",
    };
  const { error } = await db.from("agent_tasks").insert({
    owner_id: ownerId,
    business_id: businessId,
    step: "ricerca_autonoma",
    agent: "product",
    title: `Ricerca autonoma · ${plan.titolo}`.slice(0, 200),
    priority: 6,
    dedupe_key: plan.dedupeKey,
    max_attempts: PIPELINE_LIMITS.maxAttempts,
    input: { tipo: plan.tipo, messaggio: plan.messaggio },
  });
  if (error?.code === "23505")
    return { queued: false as const, reason: "Questa ricerca è già stata pianificata." };
  if (error) throw new Error(`DB write failed [autonomous research]: ${error.message}`);
  await db.from("operation_log").insert({
    owner_id: ownerId,
    kind: "pianificazione",
    detail: `Il Manager ha pianificato: ${plan.titolo}`.slice(0, 500),
  });
  return { queued: true as const, title: plan.titolo };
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
  if (opts.autoplan)
    try {
      await queueAutonomousResearch(db, ownerId, false);
    } catch (e) {
      console.error(`Autonomous planning skipped: ${e instanceof Error ? e.message : String(e)}`);
    }
  const { connectedAdapters } = await import("@/features/channels/connect.server");
  const model = await createRawModel();
  const runner = new AgentRunner(await databaseRunnerDeps(ownerId, model));
  // Autonomous research reuses the Manager's coordination: same quotas, Exa limits, stop checks and saved results.
  const research: AutonomousResearch = async (message) => {
    const { businessId, state } = await loadState(db, ownerId);
    const { databaseStore } = await import("@/features/business/research.server");
    const { databaseSourcingStore } = await import("@/features/business/sourcing.server");
    const { handleOwnerMessage } = await import("@/features/agents/orchestrate.server");
    const { loadSharedResults } = await import("@/features/business/shared.server");
    const parentId = crypto.randomUUID();
    const o = { parentId, usageByRunner: true };
    const out = await handleOwnerMessage({
      state,
      message,
      runner,
      marketStore: await databaseStore(ownerId, businessId, message, { ...o, agent: "market" }),
      productStore: await databaseSourcingStore(
        await databaseStore(ownerId, businessId, `[prodotti] ${message}`, {
          ...o,
          agent: "product",
        }),
        ownerId,
        businessId,
      ),
      shared: await loadSharedResults(db, ownerId),
      fallback: async () => {
        throw new ManagerRequestError(
          "Il Manager non ha delegato alcuna ricerca per questa richiesta autonoma.",
        );
      },
    });
    return {
      richiesta: message,
      esito: out.text.slice(0, 2500),
      ricercaId: out.delegated ? parentId : null,
      raccomandazioni: recommendations(await loadAutoOpportunities(db, ownerId)),
      nota: "Nessun prodotto è stato selezionato: la scelta commerciale resta al proprietario.",
    };
  };
  return runNextTask({
    store: databasePipelineStore(db, ownerId),
    runner,
    adapters: connectedAdapters(ownerId),
    research,
  });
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
  if (approved) {
    // Atomic in the database: the workspace row is locked, so two approvals cannot commit the same money.
    const { data, error: e } = await db.rpc("approve_operation", { p_owner: ownerId, p_id: id });
    const r = data as { ok: boolean; code?: string; available?: number } | null;
    if (e || !r) throw new ManagerRequestError("Decisione non salvata. Riprova.");
    if (!r.ok)
      throw new ManagerRequestError(
        r.code === "insufficient"
          ? `Non approvabile: l'importo supera la disponibilità reale di ${Number(r.available ?? 0).toFixed(2)} €.`
          : r.code === "stopped"
            ? "Arresto di emergenza attivo: approvazione bloccata."
            : "Questa approvazione è già stata decisa.",
      );
  } else {
    const up = await db
      .from("operation_approvals")
      .update({ status: "rifiutata", decided_at: new Date().toISOString() })
      .eq("id", id)
      .eq("owner_id", ownerId)
      .eq("status", "in attesa")
      .select("id");
    if (up.error || !up.data?.length)
      throw new ManagerRequestError("Decisione non salvata. Riprova.");
  }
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
  await db.from("operation_log").insert({
    owner_id: ownerId,
    kind: "approvazione",
    ref: id,
    detail: `${a.title}: ${approved ? "approvata" : "rifiutata"} dal proprietario`,
  });
  if (approved && a.kind === "prezzo") await executePriceChange(db, ownerId, id);
}

const logOp = async (db: Db, ownerId: string, kind: string, ref: string | null, detail: string) => {
  const { error } = await db
    .from("operation_log")
    .insert({ owner_id: ownerId, kind, ref, detail: detail.slice(0, 500) });
  if (error) console.error(`DB write failed [operation_log]: ${error.message}`);
};

/** Asks the owner to approve one exact public price for one published listing. Never below break-even. */
export async function proposePriceChange(
  db: Db,
  ownerId: string,
  listingId: string,
  price: number,
) {
  const { businessId, state } = await loadState(db, ownerId);
  if (state.settings.stopped)
    throw new ManagerRequestError("Arresto di emergenza attivo: nessuna proposta creata.");
  const { data: l } = await db
    .from("channel_listings")
    .select(
      "id,channel,external_id,idempotency_key,status,workflow_id,title,workflows(opportunity_id)",
    )
    .eq("id", listingId)
    .eq("owner_id", ownerId)
    .maybeSingle();
  if (!l || l.status !== "pubblicata" || !l.external_id)
    throw new ManagerRequestError("Inserzione non pubblicata: il prezzo non è modificabile.");
  const { data: ch } = await db
    .from("channel_assessments")
    .select("economics")
    .eq("opportunity_id", l.workflows?.opportunity_id ?? "")
    .eq("owner_id", ownerId)
    .eq("channel", l.channel)
    .maybeSingle();
  const min = (ch?.economics as unknown as Economics | null)?.breakEvenGross ?? null;
  if (min === null)
    throw new ManagerRequestError(
      "Pareggio non calcolabile: completa i dati economici prima di cambiare prezzo.",
    );
  if (price <= min)
    throw new ManagerRequestError(
      `Prezzo non proponibile: ${price.toFixed(2)} € non supera il pareggio di ${min.toFixed(2)} €.`,
    );
  const payload = {
    listingId: l.id,
    channel: l.channel,
    externalId: l.external_id,
    key: l.idempotency_key,
    priceGross: Math.round(price * 100) / 100,
  };
  const hash = await operationHash("prezzo", payload);
  const dup = await db
    .from("operation_approvals")
    .select("id")
    .eq("owner_id", ownerId)
    .eq("payload_hash", hash)
    .eq("status", "in attesa")
    .limit(1);
  if (dup.data?.length) throw new ManagerRequestError("Questa proposta di prezzo è già in attesa.");
  const { error } = await db.from("operation_approvals").insert({
    owner_id: ownerId,
    business_id: businessId,
    workflow_id: l.workflow_id,
    kind: "prezzo",
    title: `Nuovo prezzo ${payload.priceGross.toFixed(2)} € · ${l.title}`.slice(0, 200),
    payload,
    payload_hash: hash,
  });
  if (error) throw new Error(`DB write failed [price approval]: ${error.message}`);
}

/** Runs right after the owner's approval: the approval is spent once, for this exact price, before the call. */
async function executePriceChange(db: Db, ownerId: string, approvalId: string) {
  const { data: a } = await db
    .from("operation_approvals")
    .select("payload,payload_hash,title")
    .eq("id", approvalId)
    .eq("owner_id", ownerId)
    .maybeSingle();
  const p = a?.payload as
    | { listingId: string; channel: string; externalId: string; key: string; priceGross: number }
    | undefined;
  if (!a || !p) throw new ManagerRequestError("Approvazione non trovata.");
  const { connectedAdapters } = await import("@/features/channels/connect.server");
  const adapter = connectedAdapters(ownerId)[p.channel];
  if (!adapter?.updatePrice)
    throw new ManagerRequestError(
      "Approvata, ma il canale non è collegato: aggiorna il prezzo manualmente. Nessuna modifica è stata inviata.",
    );
  const hash = await operationHash("prezzo", p);
  const spent = await db.rpc("consume_operation_approval", {
    p_owner: ownerId,
    p_id: approvalId,
    p_kind: "prezzo",
    p_hash: hash,
  });
  if (hash !== a.payload_hash || spent.error || spent.data !== true) {
    await logOp(
      db,
      ownerId,
      "approvazione rifiutata dal server",
      approvalId,
      "L'approvazione non corrisponde all'operazione o è già stata utilizzata.",
    );
    throw new ManagerRequestError(
      "Approvazione non valida per questa operazione: nessun prezzo modificato.",
    );
  }
  try {
    await adapter.updatePrice({ externalId: p.externalId, key: p.key }, p.priceGross);
  } catch (e) {
    const m = e instanceof Error ? e.message : "errore sconosciuto";
    await logOp(
      db,
      ownerId,
      "esito incerto",
      approvalId,
      `${adapter.name}: prezzo non confermato — ${m}`,
    );
    throw new ManagerRequestError(
      `Aggiornamento del prezzo non confermato da ${adapter.name}: verifica sul canale prima di proporlo di nuovo.`,
    );
  }
  const up = await db
    .from("channel_listings")
    .update({ price: p.priceGross, updated_at: new Date().toISOString() })
    .eq("id", p.listingId)
    .eq("owner_id", ownerId);
  if (up.error) console.error(`DB write failed [listing price]: ${up.error.message}`);
  await logOp(
    db,
    ownerId,
    "prezzo",
    approvalId,
    `${adapter.name}: prezzo aggiornato a ${p.priceGross.toFixed(2)} €`,
  );
}

/** Reads orders from the connected channels into the owner's records. Read-only on the marketplace side. */
export async function syncOrders(db: Db, ownerId: string) {
  const { state } = await loadState(db, ownerId);
  if (state.settings.stopped)
    throw new ManagerRequestError("Arresto di emergenza attivo: nessuna sincronizzazione.");
  const { connectedAdapters } = await import("@/features/channels/connect.server");
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const out: { channel: string; orders: number; error: string }[] = [];
  for (const a of Object.values(connectedAdapters(ownerId))) {
    if (!a.fetchOrders) continue;
    try {
      const orders = await a.fetchOrders(since);
      if (orders.length) {
        const { error } = await db.from("channel_orders").upsert(
          orders.map((o) => ({
            owner_id: ownerId,
            channel: a.channel,
            external_id: o.externalId,
            reference: o.reference.slice(0, 80),
            status: o.status.slice(0, 80),
            total: o.total,
            currency: o.currency,
            placed_at: o.placedAt,
            items: o.items.slice(0, 20),
            synced_at: new Date().toISOString(),
          })),
          { onConflict: "owner_id,channel,external_id" },
        );
        if (error) throw new Error(`salvataggio non riuscito: ${error.message}`);
      }
      out.push({ channel: a.name, orders: orders.length, error: "" });
    } catch (e) {
      out.push({ channel: a.name, orders: 0, error: e instanceof Error ? e.message : "errore" });
    }
  }
  await logOp(
    db,
    ownerId,
    "sincronizzazione",
    null,
    out.length
      ? out.map((r) => `${r.channel}: ${r.error || `${r.orders} ordini`}`).join("; ")
      : "Nessun canale collegato.",
  );
  return out;
}

export async function verifyChannel(ownerId: string, channel: string) {
  const { connectedAdapters } = await import("@/features/channels/connect.server");
  const a = connectedAdapters(ownerId)[channel];
  if (!a?.verify)
    return {
      ok: false,
      detail: "Canale non collegato: credenziali assenti o non assegnate a questo proprietario.",
    };
  try {
    return await a.verify();
  } catch (e) {
    return { ok: false, detail: e instanceof Error ? e.message : "Verifica non riuscita." };
  }
}

/** The owner completes or corrects missing economic data. Values are saved as "manuale" and everything is recomputed by code. */
export async function saveManualInputs(
  db: Db,
  ownerId: string,
  opportunityId: string,
  manual: ManualInputs,
) {
  const { state } = await loadState(db, ownerId);
  const { data: o, error } = await db
    .from("product_opportunities")
    .select("id,name,facts,blockers,reliability_score,opportunity_offers(facts,suppliers(kind))")
    .eq("id", opportunityId)
    .eq("owner_id", ownerId)
    .maybeSingle();
  if (error || !o) throw new ManagerRequestError("Opportunità non trovata.");
  type F = { status?: string; value?: number | null };
  const offers = o.opportunity_offers.map((x) => ({
    f: (x.facts ?? {}) as { price?: F; moq?: F; shippingCost?: F },
    kind: x.suppliers?.kind ?? "sconosciuto",
  }));
  const best =
    offers
      .filter((x) => x.f.price?.status === "verificato")
      .sort((a, b) => (a.f.price!.value ?? 0) - (b.f.price!.value ?? 0))[0] ?? offers[0];
  const fact = (f?: F): Input =>
    f?.status === "verificato" && typeof f.value === "number" ? known(f.value) : missing();
  const facts = (o.facts ?? {}) as Result;
  const sale = (facts["salePriceVerified"] ?? facts["salePrice"]) as
    { value?: number | null; status?: string } | undefined;
  const blockers = (o.blockers ?? []) as string[];
  const r = recomputeWithManual({
    manual,
    verified: {
      salePriceGross:
        typeof sale?.value === "number" && sale.status !== "manuale"
          ? known(sale.value, sale.status === "stima" ? "stima" : "verificato")
          : missing(),
      purchaseUnit: fact(best?.f.price),
      shippingToCustomer: fact(best?.f.shippingCost),
      moq: fact(best?.f.moq),
    },
    settings: state.settings.commerce,
    supplierType: (best?.kind ?? "sconosciuto") as SupplierType,
    supplierVerified: !blockers.some((b) =>
      b.startsWith("Fornitore non sufficientemente verificato"),
    ),
    complianceIssue: blockers.some((b) => b.startsWith("Possibile problema di sicurezza")),
    reliability: o.reliability_score,
  });
  const now = new Date().toISOString();
  const priced =
    manual.salePriceGross !== null ||
    manual.purchaseUnit !== null ||
    manual.shippingToCustomer !== null;
  const up = await db
    .from("product_opportunities")
    .update({
      facts: {
        ...facts,
        salePriceVerified: sale ?? null,
        salePrice:
          manual.salePriceGross === null
            ? (sale ?? null)
            : {
                value: manual.salePriceGross,
                status: "manuale",
                method: "Inserito dal proprietario",
              },
        manual: { ...manual, origine: r.origin, aggiornatoIl: now },
      } as NonNullable<Json>,
      economics: r.economics as unknown as NonNullable<Json>,
      classification: r.classification,
      blockers: r.blockers,
      ...(priced ? { prices_checked_at: now } : {}),
    })
    .eq("id", o.id)
    .eq("owner_id", ownerId);
  must(up.error, `manual inputs ${o.id}`);
  const ch = await db.from("channel_assessments").upsert(
    r.channels.map((c) => ({
      owner_id: ownerId,
      opportunity_id: o.id,
      channel: c.channel,
      status: c.status,
      reason: c.reason,
      technical_status: c.technical,
      economics: c.economics as unknown as NonNullable<Json>,
      rule_source: c.ruleSource,
      rule_checked_at: c.ruleCheckedAt,
    })),
    { onConflict: "opportunity_id,channel" },
  );
  must(ch.error, `manual channels ${o.id}`);
  await logOp(
    db,
    ownerId,
    "dati manuali",
    o.id,
    `Dati economici aggiornati dal proprietario: ${o.name} — ${r.economics.calculable ? "economia calcolabile" : `mancano ${r.economics.missing.join(", ")}`}`,
  );
  return {
    calculable: r.economics.calculable,
    missing: r.economics.missing,
    classification: r.classification,
  };
}
