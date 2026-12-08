import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { SharedMarket, SharedOpportunity } from "@/features/agents/orchestrate.server";

/** Results agents share through the workspace (owner-scoped by RLS). Read failures share nothing. */
export async function loadSharedResults(db: SupabaseClient<Database>, ownerId?: string): Promise<{ market: SharedMarket[]; opportunities: SharedOpportunity[] }> {
  const [m, o] = await Promise.all([
    db
      .from("market_research")
      .select("id,question,report,completed_at")
      .eq("status", "completed")
      .eq("agent", "market")
      .match(ownerId ? { owner_id: ownerId } : {})
      .order("created_at", { ascending: false })
      .limit(10),
    db
      .from("product_opportunities")
      .select("name,classification,potential_score,reliability_score,prices_checked_at")
      .match(ownerId ? { owner_id: ownerId } : {})
      .order("created_at", { ascending: false })
      .limit(10),
  ]);
  if (m.error) console.error(`Shared market read failed: ${m.error.message}`);
  if (o.error) console.error(`Shared opportunities read failed: ${o.error.message}`);
  return {
    market: (m.data ?? []).flatMap((r) => {
      const summary = (r.report as { summary?: unknown } | null)?.summary;
      return typeof summary === "string" && r.completed_at
        ? [{ id: r.id, question: r.question, summary, date: r.completed_at }]
        : [];
    }),
    opportunities: (o.data ?? []).map((r) => ({
      name: r.name,
      classification: r.classification,
      potential: r.potential_score,
      reliability: r.reliability_score,
      checkedAt: r.prices_checked_at ?? "",
    })),
  };
}
