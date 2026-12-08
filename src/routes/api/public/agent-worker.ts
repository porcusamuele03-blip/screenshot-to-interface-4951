import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

/**
 * Periodic worker. Runs at most one queued task for each owner who turned autonomy on.
 * It only analyses, prepares and proposes: quotas, emergency stop and approvals are the same as manual runs.
 */
export const Route = createFileRoute("/api/public/agent-worker")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const denied = await authenticateCronRequest(request);
        if (denied) return denied;
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { runOwnerTick } = await import("@/features/commerce/pipeline.server");
        const { data, error } = await supabaseAdmin
          .from("businesses")
          .select("owner_id")
          .eq("state->settings->>autonomy", "true")
          .neq("state->settings->>stopped", "true")
          .limit(3);
        if (error) {
          console.error(`agent-worker: owners read failed: ${error.message}`);
          return Response.json({ ok: false }, { status: 500 });
        }
        const runs = await Promise.allSettled(
          (data ?? []).map((b) => runOwnerTick(supabaseAdmin, b.owner_id, { autoplan: true })),
        );
        return Response.json({
          ok: true,
          owners: runs.length,
          executed: runs.filter((r) => r.status === "fulfilled" && r.value.ran).length,
        });
      },
    },
  },
});
