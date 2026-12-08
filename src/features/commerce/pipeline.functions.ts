import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { manualSchema } from "@/features/business/manual";

const fail = async (e: unknown, fallback: string) => {
  const { ManagerRequestError } = await import("@/features/business/manager.server");
  if (!(e instanceof ManagerRequestError))
    console.error(e instanceof Error ? e.message : String(e));
  return { ok: false as const, error: e instanceof ManagerRequestError ? e.message : fallback };
};

/** Everything the owner sees about the commercial process. RLS limits every read to the signed-in owner. */
export const getPipeline = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = context.supabase;
    try {
      const { loadState, loadPosition } = await import("./pipeline.server");
      const { state } = await loadState(db, context.userId);
      const [wf, tasks, log, pos] = await Promise.all([
        db
          .from("workflows")
          .select("id,title,status,opportunity_id,created_at")
          .order("created_at", { ascending: false })
          .limit(10),
        db
          .from("agent_tasks")
          .select(
            "id,workflow_id,step,agent,title,priority,status,attempts,max_attempts,result,sources,error,scheduled_at,completed_at",
          )
          .order("priority")
          .order("created_at")
          .limit(120),
        db
          .from("operation_log")
          .select("id,kind,detail,created_at")
          .order("created_at", { ascending: false })
          .limit(15),
        loadPosition(db, context.userId, state),
      ]);
      if (wf.error || tasks.error || log.error)
        return {
          ok: false as const,
          error: "Processo commerciale non disponibile. Riprova più tardi.",
        };
      const titles = await db
        .from("operation_approvals")
        .select("id,title,created_at")
        .order("created_at", { ascending: false })
        .limit(200);
      const title = new Map((titles.data ?? []).map((t) => [t.id, t.title]));
      return {
        ok: true as const,
        workflows: wf.data ?? [],
        tasks: tasks.data ?? [],
        log: log.data ?? [],
        position: pos.position,
        approvals: pos.approvals
          .slice(0, 40)
          .map((a) => ({
            id: a.id,
            kind: a.kind,
            status: a.status,
            amount: a.amount,
            payload: a.payload,
            title: title.get(a.id) ?? a.kind,
          })),
      };
    } catch (e) {
      return fail(e, "Processo commerciale non disponibile. Riprova più tardi.");
    }
  });

export const startCommerceWorkflow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ opportunityId: z.string().uuid() }).parse(i))
  .handler(async ({ data, context }) => {
    try {
      const { startWorkflow } = await import("./pipeline.server");
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      return {
        ok: true as const,
        id: await startWorkflow(supabaseAdmin, context.userId, data.opportunityId),
      };
    } catch (e) {
      return fail(e, "Processo non avviato. Riprova.");
    }
  });

/** Manual, controlled execution of exactly one queued task for the signed-in owner. */
export const runNextAgentTask = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    try {
      const { runOwnerTick } = await import("./pipeline.server");
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      return {
        ok: true as const,
        ...(await runOwnerTick(supabaseAdmin, context.userId, { autoplan: false })),
      };
    } catch (e) {
      return fail(e, "Attività non eseguita. Riprova.");
    }
  });

export const decideOperationApproval = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) =>
    z.object({ id: z.string().uuid(), approved: z.boolean() }).parse(i),
  )
  .handler(async ({ data, context }) => {
    try {
      const { decideOperation } = await import("./pipeline.server");
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      await decideOperation(supabaseAdmin, context.userId, data.id, data.approved);
      return { ok: true as const };
    } catch (e) {
      return fail(e, "Decisione non salvata. Riprova.");
    }
  });

/** Queues a standalone task: a customer request for Support, or a general Finance analysis. */
export const addAgentTask = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) =>
    z
      .discriminatedUnion("kind", [
        z.object({
          kind: z.literal("assistenza"),
          message: z.string().trim().min(5).max(2000),
          order: z.string().trim().max(60),
        }),
        z.object({ kind: z.literal("analisi_finanziaria") }),
      ])
      .parse(i),
  )
  .handler(async ({ data, context }) => {
    try {
      const { loadState } = await import("./pipeline.server");
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { businessId, state } = await loadState(supabaseAdmin, context.userId);
      if (state.settings.stopped)
        return {
          ok: false as const,
          error: "Arresto di emergenza attivo: nessuna attività aggiunta.",
        };
      const support = data.kind === "assistenza";
      const { error } = await supabaseAdmin.from("agent_tasks").insert({
        owner_id: context.userId,
        business_id: businessId,
        step: data.kind,
        agent: support ? "support" : "finance",
        title: support
          ? `Richiesta cliente${data.order ? ` · ordine ${data.order}` : ""}`
          : "Analisi finanziaria",
        priority: support ? 1 : 4,
        // One open task per identical request: the same message is never queued twice.
        dedupe_key: support
          ? `assistenza:${data.order}:${data.message.slice(0, 120)}`
          : `analisi:${new Date().toISOString().slice(0, 10)}`,
        input: support ? { messaggio: data.message, ordine: data.order } : {},
      });
      if (error?.code === "23505")
        return { ok: false as const, error: "Questa attività è già in coda o già eseguita." };
      if (error) throw new Error(`DB write failed [agent task]: ${error.message}`);
      return { ok: true as const };
    } catch (e) {
      return fail(e, "Attività non aggiunta. Riprova.");
    }
  });

/** Integrations: what is configured, what was sent to the channels and what was read from them. No secret leaves the server. */
export const getIntegrations = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    try {
      const { integrationStatus } = await import("@/features/channels/connect.server");
      const [listings, orders] = await Promise.all([
        context.supabase
          .from("channel_listings")
          .select("id,channel,title,price,status,external_id,url,error,updated_at")
          .order("created_at", { ascending: false })
          .limit(30),
        context.supabase
          .from("channel_orders")
          .select("id,channel,reference,status,total,currency,placed_at")
          .order("placed_at", { ascending: false })
          .limit(30),
      ]);
      if (listings.error || orders.error)
        return { ok: false as const, error: "Integrazioni non disponibili. Riprova più tardi." };
      return {
        ok: true as const,
        ownerId: context.userId,
        ...integrationStatus(context.userId),
        listings: listings.data ?? [],
        orders: orders.data ?? [],
      };
    } catch (e) {
      return fail(e, "Integrazioni non disponibili. Riprova più tardi.");
    }
  });

export const verifyIntegration = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ channel: z.enum(["shopify", "ebay"]) }).parse(i))
  .handler(async ({ data, context }) => {
    const { verifyChannel } = await import("./pipeline.server");
    return verifyChannel(context.userId, data.channel);
  });

export const syncChannelOrders = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    try {
      const { syncOrders } = await import("./pipeline.server");
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      return { ok: true as const, results: await syncOrders(supabaseAdmin, context.userId) };
    } catch (e) {
      return fail(e, "Sincronizzazione non riuscita. Riprova.");
    }
  });

export const proposeListingPrice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) =>
    z.object({ listingId: z.string().uuid(), price: z.number().positive().max(100_000) }).parse(i),
  )
  .handler(async ({ data, context }) => {
    try {
      const { proposePriceChange } = await import("./pipeline.server");
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      await proposePriceChange(supabaseAdmin, context.userId, data.listingId, data.price);
      return { ok: true as const };
    } catch (e) {
      return fail(e, "Proposta non creata. Riprova.");
    }
  });

/** The owner asks the Manager to plan the next autonomous research now. It is queued, not executed. */
export const planAutonomousResearch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    try {
      const { queueAutonomousResearch } = await import("./pipeline.server");
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      return { ok: true as const, ...(await queueAutonomousResearch(supabaseAdmin, context.userId, true)) };
    } catch (e) {
      return fail(e, "Ricerca non pianificata. Riprova.");
    }
  });

export const saveOpportunityInputs = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) =>
    z.object({ opportunityId: z.string().uuid(), manual: manualSchema }).parse(i),
  )
  .handler(async ({ data, context }) => {
    try {
      const { saveManualInputs } = await import("./pipeline.server");
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      return {
        ok: true as const,
        ...(await saveManualInputs(supabaseAdmin, context.userId, data.opportunityId, data.manual)),
      };
    } catch (e) {
      return fail(e, "Dati non salvati. Riprova.");
    }
  });
