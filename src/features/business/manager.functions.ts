import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { stateSchema } from "./model";

export const askManager = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ message: z.string().trim().min(1).max(2000) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: row, error } = await context.supabase
      .from("businesses")
      .select("id,state")
      .eq("owner_id", context.userId)
      .maybeSingle();

    if (error) {
      return {
        ok: false as const,
        error: "Spazio aziendale non disponibile. La richiesta AI non è stata inviata.",
      };
    }
    const parsed = stateSchema.safeParse(row?.state);
    if (!row || !parsed.success) {
      return {
        ok: false as const,
        error: "Attiva prima il tuo spazio reale. La demo non invia richieste AI.",
      };
    }

    const { requestManagerPlan, ManagerRequestError } = await import("./manager.server");
    try {
      const { databaseStore } = await import("./research.server");
      const { createRawModel } = await import("@/features/agents/provider.server");
      const { databaseSourcingStore } = await import("./sourcing.server");
      const { AgentRunner, databaseRunnerDeps } = await import("@/features/agents/runner.server");
      const { handleOwnerMessage } = await import("@/features/agents/orchestrate.server");
      const { loadSharedResults } = await import("./shared.server");
      const parentId = crypto.randomUUID();
      const runner = new AgentRunner(await databaseRunnerDeps(context.userId, await createRawModel()));
      const opts = { parentId, usageByRunner: true };
      const marketStore = await databaseStore(context.userId, row.id, data.message, { ...opts, agent: "market" });
      const productStore = await databaseSourcingStore(
        await databaseStore(context.userId, row.id, `[prodotti] ${data.message}`, { ...opts, agent: "product" }),
        context.userId,
        row.id,
      );
      const result = await handleOwnerMessage({
        state: parsed.data,
        message: data.message,
        runner,
        marketStore,
        productStore,
        shared: await loadSharedResults(context.supabase),
        fallback: () =>
          runner.guarded("manager_plan", (signal) =>
            requestManagerPlan({ state: parsed.data, message: data.message, signal }),
          ),
      });
      return {
        ok: true as const,
        text: result.text,
        researchId: result.delegated ? parentId : undefined,
      };
    } catch (error) {
      return {
        ok: false as const,
        error:
          error instanceof ManagerRequestError
            ? error.message
            : "Richiesta AI non riuscita. Il tuo testo è ancora disponibile per riprovare.",
      };
    }
  });

export const getResearchUsage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { RESEARCH_LIMITS } = await import("./research");
    const { AI_LIMITS } = await import("@/features/agents/registry");
    const day = new Date();
    day.setUTCHours(0, 0, 0, 0);
    const month = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1));
    // RLS limits these reads to the signed-in owner's rows.
    const [usage, research] = await Promise.all([
      context.supabase
        .from("api_usage")
        .select("provider,queries,cost_eur,tokens,input_tokens,output_tokens,status,created_at")
        .gte("created_at", month.toISOString()),
      context.supabase
        .from("market_research")
        .select("id,question,status,created_at,agent")
        .order("created_at", { ascending: false })
        .limit(5),
    ]);
    const rows = usage.data ?? [];
    const exa = rows.filter((r) => r.provider === "exa" && r.status !== "reserved");
    const ai = rows.filter((r) => r.provider === "ai_gateway");
    return {
      dailyQueries: exa
        .filter((r) => r.status === "ok" && new Date(r.created_at) >= day)
        .reduce((s, r) => s + r.queries, 0),
      dailyLimit: RESEARCH_LIMITS.dailyQueries,
      monthlyEur: exa.reduce((s, r) => s + Number(r.cost_eur), 0),
      monthlyCapEur: RESEARCH_LIMITS.monthlyCapEur,
      aiRequests: ai.length,
      aiToday: ai.filter((r) => new Date(r.created_at) >= day).length,
      aiDailyLimit: AI_LIMITS.daily,
      aiMonthlyLimit: AI_LIMITS.monthly,
      aiFailed: ai.filter((r) => r.status === "failed").length,
      aiTokens: ai.reduce((s, r) => s + r.tokens, 0),
      aiInputTokens: ai.reduce((s, r) => s + r.input_tokens, 0),
      aiOutputTokens: ai.reduce((s, r) => s + r.output_tokens, 0),
      recent: (research.data ?? []).map((r) => ({
        id: r.id,
        question: r.question.replace(/^\[prodotti\] /, ""),
        agent: r.agent,
        status: r.status,
        date: r.created_at,
      })),
    };
  });

/**
 * Completed researches of the signed-in owner, rebuilt from saved data only
 * (no AI or Exa call), so the chat can recover reports lost on disconnection.
 */
export const getCompletedResearch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { rebuildResearchText, groupRecoveredRuns } = await import("./research");
    // RLS limits these reads to the signed-in owner's rows.
    const { data: rows, error } = await context.supabase
      .from("market_research")
      .select("id,parent_id,agent,question,report,completed_at")
      .eq("status", "completed")
      .order("created_at", { ascending: false })
      .limit(20);
    if (error) {
      console.error(`Research recovery read failed: ${error.message}`);
      return [];
    }
    if (!rows?.length) return [];
    const { data: sources, error: sErr } = await context.supabase
      .from("research_sources")
      .select("research_id,position,url,title,published_at,accessed_at,excerpt")
      .in(
        "research_id",
        rows.map((r) => r.id),
      )
      .order("position");
    if (sErr) {
      console.error(`Research recovery sources read failed: ${sErr.message}`);
      return [];
    }
    return groupRecoveredRuns(
      rows.flatMap((r) => {
        const stored = r.report as { text?: unknown } | null;
        const text =
          r.agent === "product"
            ? typeof stored?.text === "string"
              ? stored.text
              : null
            : rebuildResearchText(
                r.report,
                (sources ?? [])
                  .filter((s) => s.research_id === r.id)
                  .map((s) => ({
                    id: s.position,
                    url: s.url,
                    title: s.title ?? "",
                    publishedAt: s.published_at,
                    accessedAt: s.accessed_at,
                    excerpt: s.excerpt,
                  })),
              );
        return text
          ? [{ id: r.id, parentId: r.parent_id, agent: r.agent, question: r.question, date: r.completed_at ?? "", text }]
          : [];
      }),
    );
  });

const opportunityStatus = z.object({ id: z.string().uuid(), status: z.enum(["proposta", "selezionata", "scartata"]) });

/** Saved opportunities of the signed-in owner with offers, suppliers and channels (read-only). */
export const getOpportunities = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("product_opportunities")
      .select(
        "id,name,category,business_model,facts,economics,potential_score,reliability_score,reliability_class,classification,blockers,reasons,risks,alternatives,status,prices_checked_at,created_at,opportunity_offers(id,facts,source_url,verified_at,suppliers(name,url,kind,verification)),channel_assessments(channel,status,reason,technical_status,economics,rule_source,rule_checked_at)",
      )
      .order("created_at", { ascending: false })
      .limit(30);
    if (error) {
      console.error(`Opportunities read failed: ${error.message}`);
      return { ok: false as const, error: "Opportunità non disponibili. Riprova più tardi." };
    }
    return { ok: true as const, rows: data ?? [] };
  });

/** Owner decision on an opportunity: internal only, never an external action. */
export const setOpportunityStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => opportunityStatus.parse(input))
  .handler(async ({ data, context }) => {
    const { data: own, error } = await context.supabase
      .from("product_opportunities")
      .select("id")
      .eq("id", data.id)
      .maybeSingle();
    if (error || !own) return { ok: false as const, error: "Opportunità non trovata." };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error: uErr } = await supabaseAdmin
      .from("product_opportunities")
      .update({ status: data.status })
      .eq("id", data.id)
      .eq("owner_id", context.userId);
    if (uErr) {
      console.error(`DB write failed [opportunity status ${data.id}]: ${uErr.message}`);
      return { ok: false as const, error: "Decisione non salvata. Riprova." };
    }
    return { ok: true as const };
  });
