import { z } from "zod";
import { agentDefinitions } from "./model";

const agentIdSchema = z.enum(["market", "product", "marketing", "sales", "support", "finance"]);

export const managerResponseSchema = z.strictObject({
  summary: z.string().min(1).max(4000),
  verified: z.array(z.string().min(1).max(500)).max(8),
  assumptions: z.array(z.string().min(1).max(500)).max(8),
  unknowns: z.array(z.string().min(1).max(500)).max(10),
  researchPlan: z
    .array(
      z.strictObject({
        title: z.string().min(1).max(200),
        informationNeeded: z.string().min(1).max(500),
        sourceRequired: z.string().min(1).max(300),
        expectedOutput: z.string().min(1).max(500),
      }),
    )
    .min(1)
    .max(6),
  coordination: z
    .array(
      z.strictObject({
        agent: agentIdSchema,
        contribution: z.string().min(1).max(500),
        phase: z.enum(["Fase 1", "Fase successiva"]),
      }),
    )
    .length(6),
});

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
