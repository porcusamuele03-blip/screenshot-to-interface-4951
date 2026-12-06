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
      const { runMarketResearch, databaseStore } = await import("./research.server");
      const store = await databaseStore(context.userId, row.id, data.message);
      const research = await runMarketResearch({
        state: parsed.data,
        message: data.message,
        store,
      });
      if (research.delegated) return { ok: true as const, text: research.text };
      const result = await requestManagerPlan({ state: parsed.data, message: data.message });
      await store.logAi(null, "manager_plan", 0, true).catch(() => {});
      return { ok: true as const, text: result.text };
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
    const day = new Date();
    day.setUTCHours(0, 0, 0, 0);
    const month = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1));
    // RLS limits these reads to the signed-in owner's rows.
    const [usage, research] = await Promise.all([
      context.supabase
        .from("api_usage")
        .select("provider,queries,cost_eur,tokens,status,created_at")
        .gte("created_at", month.toISOString()),
      context.supabase
        .from("market_research")
        .select("id,question,status,created_at")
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
      aiTokens: ai.reduce((s, r) => s + r.tokens, 0),
      recent: (research.data ?? []).map((r) => ({
        id: r.id,
        question: r.question,
        status: r.status,
        date: r.created_at,
      })),
    };
  });
