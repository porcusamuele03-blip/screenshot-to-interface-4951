import { describe, expect, it } from "vitest";
import { agentDefinitions, emptyState } from "./model";
import { managerResponseSchema, type ManagerResponse } from "./manager";
import { ManagerRequestError, managerInstructions, requestManagerPlan } from "./manager.server";

const validResponse: ManagerResponse = {
  summary: "Serve validare la domanda prima di scegliere un prodotto.",
  verified: ["Dato interno: l'obiettivo è validare un nuovo mercato."],
  assumptions: ["Il proprietario può raccogliere dati sui clienti."],
  unknowns: ["Non sono noti domanda, concorrenti o prezzi di mercato."],
  researchPlan: [
    {
      title: "Raccogliere evidenze sulla domanda",
      informationNeeded: "Segnali di domanda per segmento e area geografica.",
      sourceRequired: "Dati di mercato da una fonte esterna da collegare.",
      expectedOutput: "Tabella di evidenze con data e provenienza da verificare.",
    },
  ],
  coordination: agentDefinitions.map((agent) => ({
    agent: agent.id,
    contribution:
      agent.id === "market"
        ? "Prepara il piano di raccolta delle evidenze."
        : "Potrà contribuire dopo una fase di attivazione separata.",
    phase: agent.id === "market" ? ("Fase 1" as const) : ("Fase successiva" as const),
  })),
};

function readyState() {
  const state = emptyState();
  state.settings.objective = "Validare un nuovo mercato.";
  return state;
}

describe("AI Manager research requests", () => {
  it("returns and formats a structured model response without claiming external research", async () => {
    const state = readyState();
    const payload = JSON.stringify(validResponse);
    let receivedInput = "";
    const result = await requestManagerPlan({
      state,
      message: "Valuta il mercato delle lampade da scrivania",
      streamFactory: async (request) => {
        receivedInput = request.input;
        return (async function* () {
          yield { type: "response.output_text.delta", delta: payload.slice(0, 40) };
          yield { type: "response.output_text.done", text: payload };
        })();
      },
    });

    expect(result.response).toEqual(validResponse);
    expect(result.text).toContain("INFORMAZIONI VERIFICATE");
    expect(result.text).toContain("IPOTESI — NON VERIFICATE");
    expect(result.text).toContain("INFORMAZIONI SCONOSCIUTE O MANCANTI");
    expect(result.text).toContain("PIANO DI RICERCA — NON ESEGUITO");
    expect(result.text).toContain("Nessuna fonte esterna è collegata o è stata consultata");
    expect(receivedInput).toContain("Valuta il mercato delle lampade da scrivania");
  });

  it("returns a safe failure without exposing provider details or inventing a response", async () => {
    let thrown: unknown;
    try {
      await requestManagerPlan({
        state: readyState(),
        message: "Analizza il mercato",
        streamFactory: async () => {
          throw new Error("provider-private-detail");
        },
      });
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(ManagerRequestError);
    expect((thrown as Error).message).toBe(
      "Risposta AI non disponibile. Il tuo testo è ancora nel campo e non è stata salvata alcuna risposta.",
    );
    expect((thrown as Error).message).not.toContain("provider-private-detail");
  });

  it("blocks AI requests while emergency stop is active", async () => {
    const state = readyState();
    state.settings.stopped = true;
    let called = false;

    await expect(
      requestManagerPlan({
        state,
        message: "Analizza il mercato",
        streamFactory: async () => {
          called = true;
          return (async function* () {})();
        },
      }),
    ).rejects.toThrow("Arresto di emergenza attivo");
    expect(called).toBe(false);
  });

  it("blocks AI requests when Market Research is suspended", async () => {
    const state = readyState();
    const market = state.agents.find((agent) => agent.id === "market");
    if (!market) throw new Error("Missing Market Research fixture");
    market.enabled = false;
    let called = false;

    await expect(
      requestManagerPlan({
        state,
        message: "Analizza il mercato",
        streamFactory: async () => {
          called = true;
          return (async function* () {})();
        },
      }),
    ).rejects.toThrow("Ricerca di mercato è sospesa");
    expect(called).toBe(false);
  });

  it("rejects malformed model output instead of saving an invented plan", async () => {
    await expect(
      requestManagerPlan({
        state: readyState(),
        message: "Analizza il mercato",
        streamFactory: async () =>
          (async function* () {
            yield { type: "response.output_text.done", text: '{"summary":"manca il piano"}' };
          })(),
      }),
    ).rejects.toThrow("formato non valido");
  });

  it("gives the Manager all six agent roles but enables only Market Research in phase 1", () => {
    const instructions = managerInstructions();
    for (const agent of agentDefinitions) expect(instructions).toContain(agent.name);
    expect(instructions).toContain('"market" (Ricerca di mercato) e "product" (Prodotti e fornitori)');
    expect(instructions).toContain("Gli altri quattro agenti");
  });

  it("requires a structured research plan in the response contract", () => {
    const { researchPlan: _researchPlan, ...withoutPlan } = validResponse;
    expect(managerResponseSchema.safeParse(withoutPlan).success).toBe(false);
  });
});
