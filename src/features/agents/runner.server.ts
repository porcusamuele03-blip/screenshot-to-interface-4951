import { ManagerRequestError } from "@/features/business/manager.server";
import { AI_LIMITS } from "./registry";
import type { AgentId } from "./registry";

export type ModelRequest = {
  name: string;
  instructions: string;
  input: string;
  schema: Record<string, unknown>;
  signal?: AbortSignal;
};
export type ModelResult = { text: string; tokens: number; inputTokens?: number; outputTokens?: number };
export type RawModel = (req: ModelRequest) => Promise<ModelResult>;

export type RunnerDeps = {
  reserveAi(kind: string, model: string): Promise<{ ok: true; id: string } | { ok: false; code: string }>;
  finishAi(id: string, r: { ok: boolean; inputTokens: number; outputTokens: number; tokens: number }): Promise<void>;
  /** Reads the live workspace: emergency stop and agent switches. */
  readControls(): Promise<{ stopped: boolean; enabled: Record<string, boolean> }>;
  model: RawModel;
};

export const MODEL_ID = "openai/gpt-6.1-sol";

export function aiQuotaMessage(code: string) {
  switch (code) {
    case "per_message":
      return `Limite di ${AI_LIMITS.perMessage} chiamate AI per messaggio raggiunto. Il risultato parziale non è stato salvato come completo.`;
    case "ai_daily":
      return `Limite giornaliero di ${AI_LIMITS.daily} chiamate AI raggiunto. Riprova domani.`;
    case "ai_monthly":
      return `Limite mensile di ${AI_LIMITS.monthly} chiamate AI raggiunto.`;
    case "ai_global":
      return "Limite globale delle chiamate AI raggiunto per questo mese.";
    default:
      return "Impossibile riservare la chiamata AI. Nessuna richiesta è stata inviata.";
  }
}

/**
 * Common agent engine for one owner message: central AI quotas, timeouts,
 * live emergency-stop checks before every external call and every save.
 */
export class AgentRunner {
  callsUsed = 0;
  private abort = new AbortController();
  constructor(private deps: RunnerDeps) {}

  get signal() {
    return this.abort.signal;
  }

  async checkStop(agent?: AgentId) {
    const c = await this.deps.readControls();
    if (c.stopped) {
      this.abort.abort();
      throw new ManagerRequestError(
        "Arresto di emergenza attivato: l'esecuzione è stata interrotta e nessun nuovo risultato è stato salvato.",
      );
    }
    if (agent && c.enabled[agent] === false)
      throw new ManagerRequestError("L'agente è stato sospeso durante l'esecuzione. Nessun nuovo risultato è stato salvato.");
  }

  /** Runs any AI call (model or custom stream) under the quotas, stop checks and timeout. */
  async guarded<T extends { tokens: number; inputTokens?: number; outputTokens?: number }>(
    kind: string,
    call: (signal: AbortSignal) => Promise<T>,
    agent?: AgentId,
  ): Promise<T> {
    if (this.callsUsed >= AI_LIMITS.perMessage) throw new ManagerRequestError(aiQuotaMessage("per_message"));
    await this.checkStop(agent);
    const r = await this.deps.reserveAi(kind, MODEL_ID);
    if (!r.ok) throw new ManagerRequestError(aiQuotaMessage(r.code));
    this.callsUsed++;
    const signal = AbortSignal.any([AbortSignal.timeout(AI_LIMITS.timeoutMs), this.abort.signal]);
    try {
      const out = await call(signal);
      await this.deps.finishAi(r.id, {
        ok: true,
        tokens: out.tokens,
        inputTokens: out.inputTokens ?? 0,
        outputTokens: out.outputTokens ?? 0,
      });
      return out;
    } catch (e) {
      // A call already sent stays recorded as executed (failed), never as cancelled.
      await this.deps.finishAi(r.id, { ok: false, tokens: 0, inputTokens: 0, outputTokens: 0 });
      throw e;
    }
  }

  model = (req: ModelRequest, agent?: AgentId): Promise<ModelResult> =>
    this.guarded(req.name, (signal) => this.deps.model({ ...req, signal }), agent);
}

/** Database-backed deps; privileged writes only after the caller was authenticated. */
export async function databaseRunnerDeps(ownerId: string, model: RawModel): Promise<RunnerDeps> {
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  return {
    model,
    async reserveAi(kind, modelId) {
      const { data, error } = await db.rpc("reserve_ai_call", {
        p_owner: ownerId,
        p_kind: kind,
        p_model: modelId,
        p_daily: AI_LIMITS.daily,
        p_monthly: AI_LIMITS.monthly,
        p_global_monthly: AI_LIMITS.globalMonthly,
      });
      if (error) {
        console.error(`reserve_ai_call failed: ${error.message}`);
        return { ok: false, code: "error" };
      }
      const r = data as { ok: boolean; id?: string; code?: string };
      return r.ok && r.id ? { ok: true, id: r.id } : { ok: false, code: r.code ?? "error" };
    },
    async finishAi(id, r) {
      const { error } = await db
        .from("api_usage")
        .update({
          status: r.ok ? "ok" : "failed",
          tokens: r.tokens,
          input_tokens: r.inputTokens,
          output_tokens: r.outputTokens,
        })
        .eq("id", id);
      if (error) console.error(`DB write failed [finishAi ${id}]: ${error.message}`);
    },
    async readControls() {
      const { data, error } = await db.from("businesses").select("state").eq("owner_id", ownerId).maybeSingle();
      if (error || !data) {
        console.error(`readControls failed: ${error?.message ?? "no workspace"}`);
        // Fail closed: without a readable state nothing new runs or is saved.
        return { stopped: true, enabled: {} };
      }
      const st = data.state as { settings?: { stopped?: boolean }; agents?: { id: string; enabled: boolean }[] };
      return {
        stopped: !!st.settings?.stopped,
        enabled: Object.fromEntries((st.agents ?? []).map((a) => [a.id, a.enabled])),
      };
    },
  };
}
