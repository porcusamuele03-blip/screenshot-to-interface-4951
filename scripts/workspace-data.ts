/**
 * Export / import of one owner's business data, as plain JSON. No migration is performed by the app:
 * this script is run by hand, with a service role key, against the database you choose.
 *
 *   bun scripts/workspace-data.ts export <owner_id> backup.json
 *   bun scripts/workspace-data.ts import backup.json [new_owner_id]
 *
 * Needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY. Import expects the schema of drizzle/migrations
 * already applied and, when new_owner_id is given, rewrites the owner of every row to that account.
 */
import { createClient } from "@supabase/supabase-js";
import { readFileSync, writeFileSync } from "node:fs";

// Parents before children, so foreign keys are satisfied on import.
const TABLES = [
  "businesses",
  "market_research",
  "research_sources",
  "suppliers",
  "product_opportunities",
  "opportunity_offers",
  "channel_assessments",
  "workflows",
  "agent_tasks",
  "operation_approvals",
  "operation_log",
  "channel_listings",
  "channel_orders",
  "api_usage",
] as const;

const [mode, a, b] = process.argv.slice(2);
const url = process.env["SUPABASE_URL"];
const key = process.env["SUPABASE_SERVICE_ROLE_KEY"];
if (!url || !key || !mode || !a) {
  console.error(
    "Usage: export <owner_id> <file> | import <file> [new_owner_id]; set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.",
  );
  process.exit(1);
}
const db = createClient(url, key, { auth: { persistSession: false } });

if (mode === "export") {
  const out: Record<string, unknown[]> = {};
  for (const t of TABLES) {
    const rows: unknown[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await db
        .from(t)
        .select("*")
        .eq("owner_id", a)
        .order("id")
        .range(from, from + 999);
      if (error) throw new Error(`${t}: ${error.message}`);
      rows.push(...(data ?? []));
      if ((data ?? []).length < 1000) break;
    }
    out[t] = rows;
    console.log(`${t}: ${rows.length}`);
  }
  writeFileSync(
    b ?? "workspace.json",
    JSON.stringify({ exportedAt: new Date().toISOString(), owner: a, tables: out }, null, 1),
  );
} else if (mode === "import") {
  const file = JSON.parse(readFileSync(a, "utf8")) as {
    tables: Record<string, Record<string, unknown>[]>;
  };
  for (const t of TABLES) {
    const rows = (file.tables[t] ?? []).map((r) => (b ? { ...r, owner_id: b } : r));
    for (let i = 0; i < rows.length; i += 200) {
      const { error } = await db.from(t).upsert(rows.slice(i, i + 200), { onConflict: "id" });
      if (error) throw new Error(`${t}: ${error.message}`);
    }
    console.log(`${t}: ${rows.length}`);
  }
} else {
  console.error(`Unknown mode: ${mode}`);
  process.exit(1);
}
