import { z } from "zod";
import type { BusinessState } from "./model";

// Owner-approved limits (Fase 2). Monthly cap is global for the Exa connection.
export const RESEARCH_LIMITS = {
  queriesPerRequest: 3,
  dailyQueries: 30,
  monthlyCapEur: 5,
  // Worst-case reservation per query: search + highlights for up to 5 results.
  reservePerQueryEur: 0.02,
  // Prudent conversion: 1 USD counted as 1 EUR (overestimates spend).
  usdToEur: 1,
  resultsPerQuery: 5,
  maxSources: 12,
  excerptChars: 1500,
  staleAfterMonths: 18,
} as const;

export const delegationSchema = z.strictObject({
  delegate: z.boolean(),
  objective: z.string().max(500),
  queries: z.array(z.string().min(1).max(300)).max(5),
});
export type Delegation = z.infer<typeof delegationSchema>;
export const delegationJsonSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    delegate: { type: "boolean" },
    objective: { type: "string" },
    queries: { type: "array", items: { type: "string" } },
  },
  required: ["delegate", "objective", "queries"],
} as const;

const areas = ["domanda", "tendenze", "concorrenza", "prezzi", "opportunita", "altro"] as const;
const kinds = ["verificato", "stima", "ipotesi"] as const;

export const reportSchema = z.strictObject({
  summary: z.string().min(1).max(3000),
  findings: z
    .array(
      z.strictObject({
        area: z.enum(areas),
        kind: z.enum(kinds),
        claim: z.string().min(1).max(600),
        sources: z.array(z.number().int()).max(5),
        quote: z.string().max(400),
        method: z.string().max(400),
      }),
    )
    .max(20),
  unknowns: z.array(z.string().min(1).max(400)).max(10),
  limits: z.array(z.string().min(1).max(400)).max(10),
});
export type ResearchReport = z.infer<typeof reportSchema>;
export type Finding = ResearchReport["findings"][number];
export const reportJsonSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    summary: { type: "string" },
    findings: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          area: { type: "string", enum: areas },
          kind: { type: "string", enum: kinds },
          claim: { type: "string" },
          sources: { type: "array", items: { type: "integer" } },
          quote: { type: "string" },
          method: { type: "string" },
        },
        required: ["area", "kind", "claim", "sources", "quote", "method"],
      },
    },
    unknowns: { type: "array", items: { type: "string" } },
    limits: { type: "array", items: { type: "string" } },
  },
  required: ["summary", "findings", "unknowns", "limits"],
} as const;

export type ResearchSource = {
  id: number;
  url: string;
  title: string;
  publishedAt: string | null;
  accessedAt: string;
  excerpt: string;
};

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Removes confidential workspace data from a query before it leaves the server. */
export function sanitizeQuery(query: string, state: BusinessState) {
  const words = new Set<string>();
  const add = (v: string | undefined) => {
    const t = v?.trim();
    if (t && t.length >= 3 && t !== "La mia azienda") words.add(t);
  };
  add(state.settings.name);
  state.products.forEach((p) => add(p.supplier));
  state.orders.forEach((o) => add(o.customer));
  const numbers = new Set<string>();
  const addNum = (n: number) => {
    if (Number.isFinite(n) && n > 0) {
      numbers.add(String(n));
      numbers.add(String(n).replace(".", ","));
    }
  };
  addNum(state.settings.budget);
  addNum(state.settings.operationLimit);
  state.products.forEach((p) => {
    addNum(p.price);
    addNum(p.purchase);
  });
  let out = query;
  for (const w of [...words].sort((a, b) => b.length - a.length)) {
    out = out.replace(new RegExp(escapeRegex(w), "gi"), " ");
  }
  for (const n of numbers) {
    out = out.replace(new RegExp(`(?<![\\d.,])${escapeRegex(n)}(?![\\d.,]*\\d)`, "g"), " ");
  }
  out = out.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, " ");
  return out.replace(/\s+/g, " ").trim().slice(0, 300);
}

export function prepareQueries(queries: string[], state: BusinessState) {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const q of queries) {
    const clean = sanitizeQuery(q, state);
    const key = clean.toLowerCase();
    if (clean.length < 3 || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length === RESEARCH_LIMITS.queriesPerRequest) break;
  }
  return out;
}

export function normalizeText(value: string) {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[“”«»"'’‘`]/g, "")
    .replace(/[^\p{L}\p{N}%€$.,]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** A verified claim stays verified only when its quote really appears in a cited source. */
export function validateFindings(report: ResearchReport, sources: ResearchSource[]) {
  const byId = new Map(sources.map((s) => [s.id, s]));
  const downgraded: string[] = [];
  const findings = report.findings.map((f): Finding => {
    const cited = f.sources.filter((id) => byId.has(id));
    const quote = normalizeText(f.quote);
    const supported =
      quote.length >= 15 &&
      cited.some((id) => normalizeText(byId.get(id)!.excerpt).includes(quote));
    if (f.kind === "verificato" && !supported) {
      downgraded.push(f.claim);
      return { ...f, kind: "ipotesi", sources: cited, quote: "" };
    }
    if (f.kind === "stima" && (!cited.length || !f.method.trim())) {
      downgraded.push(f.claim);
      return { ...f, kind: "ipotesi", sources: cited };
    }
    return { ...f, sources: cited, quote: f.kind === "ipotesi" ? "" : f.quote };
  });
  return { report: { ...report, findings }, downgraded };
}

export function staleSources(sources: ResearchSource[], now = new Date()) {
  const limit = new Date(now);
  limit.setMonth(limit.getMonth() - RESEARCH_LIMITS.staleAfterMonths);
  return sources.filter((s) => !s.publishedAt || new Date(s.publishedAt) < limit);
}

const areaLabel: Record<Finding["area"], string> = {
  domanda: "Domanda",
  tendenze: "Tendenze",
  concorrenza: "Concorrenza",
  prezzi: "Prezzi",
  opportunita: "Opportunità",
  altro: "Altro",
};

export function formatResearchReport(input: {
  report: ResearchReport;
  sources: ResearchSource[];
  queries: string[];
  downgraded: string[];
  failedQueries: number;
  costEur: number;
}) {
  const { report, sources, queries } = input;
  const section = (kind: Finding["kind"], empty: string) => {
    const items = report.findings.filter((f) => f.kind === kind);
    if (!items.length) return `- ${empty}`;
    return items
      .map((f) => {
        const refs = f.sources.length ? ` [${f.sources.join(", ")}]` : "";
        const quote = f.quote ? `\n  Estratto: “${f.quote}”` : "";
        const method = kind === "stima" && f.method ? `\n  Metodo: ${f.method}` : "";
        return `- ${areaLabel[f.area]}: ${f.claim}${refs}${quote}${method}`;
      })
      .join("\n");
  };
  const stale = staleSources(sources);
  const limits = [
    ...report.limits,
    ...(input.downgraded.length
      ? [
          `${input.downgraded.length} affermazioni non supportate dal testo delle fonti sono state declassate a ipotesi.`,
        ]
      : []),
    ...(input.failedQueries
      ? [`${input.failedQueries} ricerche non sono riuscite e non sono state sostituite.`]
      : []),
    ...(stale.length
      ? [
          `${stale.length} fonti sono senza data o più vecchie di ${RESEARCH_LIMITS.staleAfterMonths} mesi.`,
        ]
      : []),
    "Gli estratti provengono da pagine web non verificate manualmente: controlla le fonti prima di decidere.",
  ];
  const sourceList = sources.length
    ? sources
        .map(
          (s) =>
            `[${s.id}] ${s.title || "Senza titolo"}\n    ${s.url}\n    Pubblicata: ${s.publishedAt ? s.publishedAt.slice(0, 10) : "data non indicata"} · Consultata: ${s.accessedAt.slice(0, 16).replace("T", " ")} UTC`,
        )
        .join("\n")
    : "- Nessuna fonte restituita.";

  return `RICERCA DI MERCATO — RISULTATI REALI

SINTESI
${report.summary}

DATI VERIFICATI — SUPPORTATI DAL TESTO DELLE FONTI
${section("verificato", "Nessun dato verificato nelle fonti raccolte.")}

STIME — DERIVATE DALLE FONTI
${section("stima", "Nessuna stima.")}

IPOTESI — NON VERIFICATE
${section("ipotesi", "Nessuna ipotesi.")}

INFORMAZIONI ANCORA SCONOSCIUTE
${report.unknowns.length ? report.unknowns.map((u) => `- ${u}`).join("\n") : "- Nessuna indicata."}

FONTI CONSULTATE
${sourceList}

RICERCHE ESEGUITE
${queries.map((q) => `- ${q}`).join("\n")}

LIMITI
${limits.map((l) => `- ${l}`).join("\n")}

CONSUMO
Ricerca web: ${input.costEur.toFixed(4)} € (${queries.length} query).

LIMITI OPERATIVI
Solo lettura di pagine pubbliche. Nessun acquisto, pagamento, pubblicazione, contatto o altra azione esterna è stata effettuata o autorizzata.`;
}
