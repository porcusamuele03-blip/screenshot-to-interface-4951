import { GatewayError, streamResponse } from "@lovable.dev/ai-gateway";
import { agentDefinitions, metrics, stateSchema, type BusinessState } from "./model";
import {
  formatManagerResponse,
  managerResponseJsonSchema,
  managerLimitsPrompt,
  normalizeManagerResponse,
  type ManagerResponse,
} from "./manager";

export class ManagerRequestError extends Error {}

type ManagerStreamEvent = {
  type: string;
  delta?: unknown;
  text?: unknown;
  response?: { usage?: { total_tokens?: number; input_tokens?: number; output_tokens?: number } | null };
};

type ManagerStreamRequest = {
  instructions: string;
  input: string;
  signal?: AbortSignal;
};

type ManagerStreamFactory = (
  request: ManagerStreamRequest,
) => Promise<AsyncIterable<ManagerStreamEvent>>;

export function assertManagerAvailable(state: BusinessState) {
  if (state.settings.stopped) {
    throw new ManagerRequestError(
      "Arresto di emergenza attivo: il Manager AI non può elaborare nuove richieste.",
    );
  }
  if (!state.agents.find((agent) => agent.id === "market")?.enabled) {
    throw new ManagerRequestError(
      "Ricerca di mercato è sospesa. Riattivala nella pagina Agenti prima di continuare.",
    );
  }
}

export function managerInstructions() {
  const team = agentDefinitions
    .map(
      (agent) =>
        `${agent.id}: ${agent.name} — ${agent.description} Responsabilità: ${agent.responsibilities.join(", ")}.`,
    )
    .join("\n");

  return `Sei l'AI Manager di AI Entrepreneur. Rispondi sempre e soltanto in italiano.
Coordini questi sei agenti esistenti:
${team}

Agenti attivi: soltanto tu, "market" (Ricerca di mercato) e "product" (Prodotti e fornitori) potete essere eseguiti; per loro phase "Fase 1" significa attivo. Gli altri quattro agenti devono avere phase "Fase successiva" e non vengono eseguiti.
Il tuo compito è analizzare la domanda aziendale, riconoscere le informazioni mancanti e produrre un piano di ricerca strutturato. Non eseguire il piano.

LIMITI TASSATIVI:
- Non hai strumenti web, fonti esterne, strumenti di ricerca o azioni esterne. Non simularli.
- Non affermare mai di aver cercato online, consultato fonti, trovato fornitori, prezzi, clienti, domanda o dati di mercato.
- Non inventare nomi di fornitori, siti, prezzi, clienti, statistiche o risultati di mercato. Le fonti nel piano devono essere categorie di dati o fonti da raccogliere in futuro, mai fonti già consultate.
- Non effettuare né autorizzare acquisti, spese pubblicitarie, pubblicazioni, pagamenti, ordini, rimborsi, comunicazioni o altre azioni esterne. Non creare attività o approvazioni.
- Distingui rigorosamente fatti, ipotesi e incognite. In "verified" inserisci soltanto fatti presenti nel contesto interno fornito, iniziando ogni voce con "Dato interno:". Non dichiarare verifiche esterne. Se non ci sono dati interni pertinenti, restituisci un elenco vuoto.
- In "assumptions" inserisci solo ipotesi esplicite e utili, mai presentate come fatti. In "unknowns" elenca le informazioni necessarie ma assenti.
- Il piano deve contenere da 1 a 6 passi concreti, ciascuno con informazione da reperire, categoria di fonte necessaria e risultato atteso. Scrivi nel testo che la fonte è da collegare o raccogliere, non che è disponibile.
- In "coordination" restituisci esattamente una voce per ciascuno dei sei agenti. Per gli agenti futuri descrivi soltanto un possibile contributo successivo, senza eseguirlo.
- Usa la cronologia per continuità, ma non trattare vecchie risposte o dati dimostrativi come fonti verificate.

- ${managerLimitsPrompt}

Restituisci esclusivamente JSON conforme allo schema richiesto.`;
}

function managerContext(state: BusinessState, message: string) {
  const summary = metrics(state);
  return JSON.stringify({
    domandaAttuale: message,
    azienda: {
      nome: state.settings.name,
      descrizione: state.settings.description,
      obiettivo: state.settings.objective,
      valuta: state.settings.currency,
      budgetRegistrato: state.settings.budget,
      limiteOperazione: state.settings.operationLimit,
      disponibilitaCalcolata: summary.available,
    },
    prodottiInterni: state.products.map((product) => ({
      nome: product.name,
      categoria: product.category,
      fornitoreDichiarato: product.supplier,
      prezzoInterno: product.price,
      costoAcquistoInterno: product.purchase,
      stato: product.status,
      scorteInterne: product.stock,
      nota: "Valori inseriti nei registri; non verificati con fonti esterne.",
    })),
    conteggiInterni: {
      ordiniRegistrati: summary.orders,
      clientiRegistrati: summary.customers,
      attivita: state.tasks.length,
      approvazioniInAttesa: state.approvals.filter((item) => item.status === "In attesa").length,
    },
    cronologiaRecente: state.conversations.slice(-12).map((message) => ({
      ruolo: message.role,
      testo: message.text,
      data: message.date,
    })),
    fontiEsterneCollegamento: "Nessuna fonte esterna collegata o consultata.",
  });
}

async function defaultStreamFactory(request: ManagerStreamRequest) {
  return streamResponse(
    {
    model: "openai/gpt-6.1-sol",
    instructions: request.instructions,
    input: [{ role: "user", content: request.input }],
    text: {
      format: {
        type: "json_schema",
        name: "manager_research_plan",
        schema: managerResponseJsonSchema,
        strict: true,
      },
    },
    },
    request.signal ? { signal: request.signal } : undefined,
  );
}

function gatewayFailure(error: GatewayError) {
  console.error("AI Manager gateway failure", error.toJSON());
  if (error.code === "payment_required") {
    return "Crediti AI insufficienti. Il proprietario dello spazio deve ripristinare i crediti prima di riprovare.";
  }
  if (error.code === "rate_limited") {
    return "Il servizio AI è temporaneamente occupato. Attendi prima di inviare una nuova richiesta.";
  }
  if (error.code === "configuration_error" || error.code === "authentication_error") {
    return "Il servizio AI non è configurato correttamente. La tua richiesta non è stata salvata.";
  }
  if (error.code === "permission_denied") {
    return "Il servizio AI non è autorizzato per questo spazio. Nessuna risposta è stata generata.";
  }
  return "Il modello non ha completato la richiesta. Il testo è ancora nel campo: puoi riprovare consapevolmente più tardi.";
}

export async function requestManagerPlan({
  state: untrustedState,
  message,
  streamFactory = defaultStreamFactory,
  signal,
}: {
  state: BusinessState;
  message: string;
  streamFactory?: ManagerStreamFactory;
  signal?: AbortSignal;
}): Promise<{ response: ManagerResponse; text: string; tokens: number; inputTokens: number; outputTokens: number }> {
  const state = stateSchema.parse(untrustedState);
  assertManagerAvailable(state);

  try {
    const stream = await streamFactory({
      instructions: managerInstructions(),
      input: managerContext(state, message),
      ...(signal ? { signal } : {}),
    });
    let deltas = "";
    let completedText = "";
    const usage = { tokens: 0, inputTokens: 0, outputTokens: 0 };
    for await (const event of stream) {
      if (event.type === "response.output_text.delta" && typeof event.delta === "string") {
        deltas += event.delta;
      }
      if (event.type === "response.output_text.done" && typeof event.text === "string") {
        completedText = event.text;
      }
      if (event.type === "response.completed" && event.response?.usage) {
        usage.tokens = Number(event.response.usage.total_tokens ?? 0) || 0;
        usage.inputTokens = Number(event.response.usage.input_tokens ?? 0) || 0;
        usage.outputTokens = Number(event.response.usage.output_tokens ?? 0) || 0;
      }
    }
    const raw = completedText || deltas;
    if (!raw) {
      throw new ManagerRequestError(
        "Il modello non ha restituito una risposta utilizzabile. Il tuo testo non è stato salvato.",
      );
    }
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch (e) {
      console.error(
        `Manager validation failed: invalid_json (${raw.length} chars): ${e instanceof Error ? e.message : "parse error"}`,
      );
      json = null;
    }
    const parsed = normalizeManagerResponse(json);
    if (parsed.ok && parsed.trimmed.length)
      console.warn(`Manager response trimmed: ${parsed.trimmed.join("; ")}`);
    if (!parsed.ok && json !== null) console.error(`Manager validation failed: ${parsed.reason}`);
    if (!parsed.ok) {
      throw new ManagerRequestError(
        "Il modello ha restituito un formato non valido. Nessuna risposta è stata salvata.",
      );
    }
    return { response: parsed.data, text: formatManagerResponse(parsed.data), ...usage };
  } catch (error) {
    if (error instanceof ManagerRequestError) throw error;
    if (error instanceof GatewayError) throw new ManagerRequestError(gatewayFailure(error));
    console.error("AI Manager response failure", error instanceof Error ? error.name : "Unknown");
    throw new ManagerRequestError(
      "Risposta AI non disponibile. Il tuo testo è ancora nel campo e non è stata salvata alcuna risposta.",
    );
  }
}
