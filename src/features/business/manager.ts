import { z } from "zod";
import { agentDefinitions } from "./model";

const agentIdSchema = z.enum(["market", "product", "marketing", "sales", "support", "finance"]);

// Single source of truth for Manager response limits: server validation and AI prompt.
export const MANAGER_LIMITS = {
  summaryChars: 4000,
  listItems: 8,
  unknowns: 10,
  itemChars: 500,
  planSteps: 6,
  titleChars: 200,
  sourceChars: 300,
} as const;
const M = MANAGER_LIMITS;

export const managerLimitsPrompt = `Limiti di formato obbligatori: "summary" al massimo ${M.summaryChars} caratteri; al massimo ${M.listItems} voci in "verified" e in "assumptions", ${M.unknowns} in "unknowns"; ogni voce al massimo ${M.itemChars} caratteri; da 1 a ${M.planSteps} passi in "researchPlan" (titolo al massimo ${M.titleChars} caratteri, fonte al massimo ${M.sourceChars}). Se hai più contenuti, condensa.`;

export const managerResponseSchema = z.strictObject({
  summary: z.string().min(1).max(M.summaryChars),
  verified: z.array(z.string().min(1).max(M.itemChars)).max(M.listItems),
  assumptions: z.array(z.string().min(1).max(M.itemChars)).max(M.listItems),
  unknowns: z.array(z.string().min(1).max(M.itemChars)).max(M.unknowns),
  researchPlan: z
    .array(
      z.strictObject({
        title: z.string().min(1).max(M.titleChars),
        informationNeeded: z.string().min(1).max(M.itemChars),
        sourceRequired: z.string().min(1).max(M.sourceChars),
        expectedOutput: z.string().min(1).max(M.itemChars),
      }),
    )
    .min(1)
    .max(M.planSteps),
  coordination: z
    .array(
      z.strictObject({
        agent: agentIdSchema,
        contribution: z.string().min(1).max(M.itemChars),
        phase: z.enum(["Fase 1", "Fase successiva"]),
      }),
    )
    .length(6),
});

function cut(value: string, max: number) {
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;
}
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/**
 * Fits an oversize Manager response into MANAGER_LIMITS (trims lists and texts,
 * drops empty items, keeps one coordination entry per agent). Returns null with a
 * precise reason when the response cannot satisfy the schema.
 */
export function normalizeManagerResponse(
  raw: unknown,
): { ok: true; data: ManagerResponse; trimmed: string[] } | { ok: false; reason: string } {
  if (!raw || typeof raw !== "object") return { ok: false, reason: "not an object" };
  const r = raw as Record<string, unknown>;
  const trimmed: string[] = [];
  const list = (key: string, max: number) => {
    const items = arr(r[key]).map(str).filter(Boolean);
    if (items.length > max) trimmed.push(`${key}: ${items.length} > ${max}`);
    return items.slice(0, max).map((v) => cut(v, M.itemChars));
  };
  const plan = arr(r["researchPlan"])
    .map((x) => (x && typeof x === "object" ? (x as Record<string, unknown>) : {}))
    .map((x) => ({
      title: cut(str(x["title"]), M.titleChars),
      informationNeeded: cut(str(x["informationNeeded"]), M.itemChars),
      sourceRequired: cut(str(x["sourceRequired"]), M.sourceChars),
      expectedOutput: cut(str(x["expectedOutput"]), M.itemChars),
    }));
  if (plan.length > M.planSteps) trimmed.push(`researchPlan: ${plan.length} > ${M.planSteps}`);
  const seen = new Set<unknown>();
  const coordination = arr(r["coordination"])
    .map((x) => (x && typeof x === "object" ? (x as Record<string, unknown>) : {}))
    .filter((x) => !seen.has(x["agent"]) && seen.add(x["agent"]))
    .map((x) => ({ ...x, contribution: cut(str(x["contribution"]), M.itemChars) }));
  const candidate = {
    summary: cut(str(r["summary"]), M.summaryChars),
    verified: list("verified", M.listItems),
    assumptions: list("assumptions", M.listItems),
    unknowns: list("unknowns", M.unknowns),
    researchPlan: plan.slice(0, M.planSteps),
    coordination,
  };
  const parsed = managerResponseSchema.safeParse(candidate);
  if (!parsed.success)
    return {
      ok: false,
      reason: parsed.error.issues
        .slice(0, 5)
        .map((i) => `${i.path.map(String).join(".") || "(root)"}: ${i.message}`)
        .join("; "),
    };
  return { ok: true, data: parsed.data, trimmed };
}

export type ManagerResponse = z.infer<typeof managerResponseSchema>;

// OpenAI strict structured output: every property is required and every object
// rejects undeclared properties. Keep this in sync with managerResponseSchema.
export const managerResponseJsonSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    summary: { type: "string" },
    verified: { type: "array", items: { type: "string" } },
    assumptions: { type: "array", items: { type: "string" } },
    unknowns: { type: "array", items: { type: "string" } },
    researchPlan: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          title: { type: "string" },
          informationNeeded: { type: "string" },
          sourceRequired: { type: "string" },
          expectedOutput: { type: "string" },
        },
        required: ["title", "informationNeeded", "sourceRequired", "expectedOutput"],
      },
    },
    coordination: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          agent: {
            type: "string",
            enum: ["market", "product", "marketing", "sales", "support", "finance"],
          },
          contribution: { type: "string" },
          phase: { type: "string", enum: ["Fase 1", "Fase successiva"] },
        },
        required: ["agent", "contribution", "phase"],
      },
    },
  },
  required: ["summary", "verified", "assumptions", "unknowns", "researchPlan", "coordination"],
} as const;

function list(items: string[], empty: string) {
  return items.length ? items.map((item) => `- ${item}`).join("\n") : `- ${empty}`;
}

export function formatManagerResponse(response: ManagerResponse) {
  const plan = response.researchPlan
    .map(
      (step, index) =>
        `${index + 1}. ${step.title}\n   Informazione da reperire: ${step.informationNeeded}\n   Fonte necessaria, non collegata: ${step.sourceRequired}\n   Risultato atteso: ${step.expectedOutput}`,
    )
    .join("\n");
  const coordination = agentDefinitions
    .map((definition) => {
      const item = response.coordination.find((entry) => entry.agent === definition.id);
      return `- ${definition.name} · ${item?.phase ?? "Fase successiva"}: ${item?.contribution ?? "Nessuna esecuzione AI in questa fase."}`;
    })
    .join("\n");

  return `AI MANAGER — ANALISI E PIANO DI RICERCA

SINTESI
${response.summary}

INFORMAZIONI VERIFICATE
${list(response.verified, "Nessuna informazione verificata nei dati interni disponibili.")}

IPOTESI — NON VERIFICATE
${list(response.assumptions, "Nessuna ipotesi formulata.")}

INFORMAZIONI SCONOSCIUTE O MANCANTI
${list(response.unknowns, "Nessuna ulteriore lacuna indicata.")}

PIANO DI RICERCA — NON ESEGUITO
${plan}

COORDINAMENTO DEI SEI AGENTI
${coordination}

LIMITI OPERATIVI
Nessuna fonte esterna è collegata o è stata consultata. “Verificato” indica soltanto un dato presente nelle informazioni interne fornite, non una verifica esterna. Il piano non è stato eseguito. Nessun acquisto, pagamento, investimento pubblicitario, pubblicazione, ordine, contatto con fornitori o clienti e nessun’altra azione esterna è stata effettuata o autorizzata.`;
}
