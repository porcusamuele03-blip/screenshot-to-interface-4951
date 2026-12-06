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

export const DELEGATION_LIMITS = { objectiveChars: 500, queryChars: 300 } as const;

/**
 * Fits the Manager's delegation into the limits the server accepts instead of
 * rejecting it: extra queries are dropped (only queriesPerRequest are ever run),
 * long texts are shortened. Returns a precise reason when the shape is invalid.
 */
export function normalizeDelegation(
  raw: unknown,
): { ok: true; data: Delegation; trimmed: string[] } | { ok: false; reason: string } {
  if (!raw || typeof raw !== "object") return { ok: false, reason: "not an object" };
  const r = raw as Record<string, unknown>;
  if (typeof r["delegate"] !== "boolean") return { ok: false, reason: "delegate: not boolean" };
  const trimmed: string[] = [];
  const objective = typeof r["objective"] === "string" ? r["objective"].trim() : "";
  if (objective.length > DELEGATION_LIMITS.objectiveChars) trimmed.push("objective too long");
  const all = (Array.isArray(r["queries"]) ? r["queries"] : [])
    .filter((q): q is string => typeof q === "string")
    .map((q) => q.trim())
    .filter(Boolean);
  if (all.length > RESEARCH_LIMITS.queriesPerRequest)
    trimmed.push(`queries: ${all.length} > ${RESEARCH_LIMITS.queriesPerRequest}`);
  if (all.some((q) => q.length > DELEGATION_LIMITS.queryChars)) trimmed.push("query too long");
  return {
    ok: true,
    trimmed,
    data: {
      delegate: r["delegate"],
      objective: objective.slice(0, DELEGATION_LIMITS.objectiveChars),
      queries: all
        .slice(0, RESEARCH_LIMITS.queriesPerRequest)
        .map((q) => q.slice(0, DELEGATION_LIMITS.queryChars)),
    },
  };
}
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

// Single source of truth for report limits: used by the server validation and the AI prompt.
export const REPORT_LIMITS = {
  findings: 25,
  unknowns: 10,
  limits: 10,
  summaryChars: 3000,
  claimChars: 600,
  quoteChars: 400,
  methodChars: 400,
  listItemChars: 400,
  sourcesPerFinding: 5,
} as const;

const L = REPORT_LIMITS;
const findingShape = {
  area: z.enum(areas),
  kind: z.enum(kinds),
  claim: z.string().min(1),
  sources: z.array(z.number().int()),
  quote: z.string(),
  method: z.string(),
};
/** Structure check only: oversize content is trimmed by normalizeReport, not rejected. */
export const rawReportSchema = z.strictObject({
  summary: z.string().min(1),
  findings: z.array(z.strictObject(findingShape)),
  unknowns: z.array(z.string()),
  limits: z.array(z.string()),
});
export const reportSchema = z.strictObject({
  summary: z.string().min(1).max(L.summaryChars),
  findings: z
    .array(
      z.strictObject({
        ...findingShape,
        claim: z.string().min(1).max(L.claimChars),
        sources: z.array(z.number().int()).max(L.sourcesPerFinding),
        quote: z.string().max(L.quoteChars),
        method: z.string().max(L.methodChars),
      }),
    )
    .max(L.findings),
  unknowns: z.array(z.string().min(1).max(L.listItemChars)).max(L.unknowns),
  limits: z.array(z.string().min(1).max(L.listItemChars)).max(L.limits),
});
export type ResearchReport = z.infer<typeof reportSchema>;
export type Finding = ResearchReport["findings"][number];

export const reportLimitsPrompt = `Limiti obbligatori: al massimo ${L.findings} elementi in "findings", ${L.unknowns} in "unknowns" e ${L.limits} in "limits". "summary" al massimo ${L.summaryChars} caratteri; ogni "claim" al massimo ${L.claimChars}; "quote" e "method" al massimo ${L.quoteChars}; ogni voce di "unknowns" e "limits" al massimo ${L.listItemChars}; al massimo ${L.sourcesPerFinding} fonti per elemento. Se hai più contenuti, condensa e privilegia i dati verificati.`;

function cut(value: string, max: number) {
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;
}

/**
 * Fits a structurally valid report into REPORT_LIMITS without discarding it.
 * Keeps verified findings first; quotes are never shortened (a cut quote would
 * fail citation validation), oversize quotes are dropped and the finding is then
 * downgraded by validateFindings. Returns a description of every cut.
 */
export function normalizeReport(raw: z.infer<typeof rawReportSchema>) {
  const truncations: string[] = [];
  const order = { verificato: 0, stima: 1, ipotesi: 2 } as const;
  let findings = raw.findings;
  if (findings.length > L.findings) {
    findings = findings
      .map((f, i) => ({ f, i }))
      .sort((a, b) => order[a.f.kind] - order[b.f.kind] || a.i - b.i)
      .slice(0, L.findings)
      .sort((a, b) => a.i - b.i)
      .map((x) => x.f);
    truncations.push(
      `findings: ${raw.findings.length} > ${L.findings}, scartati ${raw.findings.length - L.findings} elementi (priorità ai dati verificati)`,
    );
  }
  let longText = 0;
  let longQuote = 0;
  const fixed = findings.map((f) => {
    const claim = cut(f.claim, L.claimChars);
    const method = cut(f.method, L.methodChars);
    if (claim !== f.claim || method !== f.method) longText++;
    const quote = f.quote.length > L.quoteChars ? "" : f.quote;
    if (quote !== f.quote) longQuote++;
    return { ...f, claim, method, quote, sources: f.sources.slice(0, L.sourcesPerFinding) };
  });
  if (longText) truncations.push(`${longText} testi di elementi accorciati`);
  if (longQuote) truncations.push(`${longQuote} citazioni troppo lunghe rimosse`);
  const list = (name: "unknowns" | "limits", max: number) => {
    const items = raw[name].map((v) => v.trim()).filter(Boolean);
    if (items.length > max)
      truncations.push(
        `${name}: ${items.length} > ${max}, scartati ${items.length - max} elementi`,
      );
    return items.slice(0, max).map((v) => cut(v, L.listItemChars));
  };
  const unknowns = list("unknowns", L.unknowns);
  const limits = list("limits", L.limits);
  const summary = cut(raw.summary, L.summaryChars);
  if (summary !== raw.summary) truncations.push("sintesi accorciata");
  const report: ResearchReport = reportSchema.parse({ summary, findings: fixed, unknowns, limits });
  return { report, truncations };
}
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
  truncations?: string[];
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
    ...(input.truncations?.length
      ? [
          `Il rapporto superava i limiti di formato ed è stato ridotto: ${input.truncations.join("; ")}.`,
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

/** Rebuilds the chat text of a completed, stored research without any AI or Exa call. */
export function rebuildResearchText(
  stored: unknown,
  sources: ResearchSource[],
): string | null {
  if (!stored || typeof stored !== "object") return null;
  const r = stored as Record<string, unknown>;
  const report = reportSchema.safeParse({
    summary: r["summary"],
    findings: r["findings"],
    unknowns: r["unknowns"],
    limits: r["limits"],
  });
  if (!report.success) return null;
  const strings = (v: unknown) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  return formatResearchReport({
    report: report.data,
    sources,
    queries: strings(r["queries"]),
    downgraded: strings(r["downgraded"]),
    truncations: strings(r["truncations"]),
    failedQueries: typeof r["failedQueries"] === "number" ? r["failedQueries"] : 0,
    costEur: Number(r["costEur"] ?? 0),
  });
}

/** Completed researches whose report is not yet in the chat (by id, or by question + report). */
export function missingResearch<T extends { id: string; question: string }>(
  completed: T[],
  conversations: { role: string; text: string; researchId?: string | undefined }[],
): T[] {
  const ids = new Set(conversations.map((c) => c.researchId).filter(Boolean));
  return completed.filter((r) => {
    if (ids.has(r.id)) return false;
    return !conversations.some(
      (c, i) =>
        c.role === "owner" &&
        c.text.trim() === r.question.trim() &&
        conversations[i + 1]?.role === "manager" &&
        /^(RICERCA DI MERCATO|PRODOTTI E FORNITORI)/.test(conversations[i + 1]!.text),
    );
  });
}

/**
 * Groups completed runs of one owner message (same parent) into one chat entry:
 * market first, then products. Runs without parent keep their own id (Fase 2 rows).
 */
export function groupRecoveredRuns(
  runs: { id: string; parentId: string | null; agent: string; question: string; date: string; text: string }[],
) {
  const groups = new Map<string, typeof runs>();
  for (const r of runs) {
    const key = r.parentId ?? r.id;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups.entries()].map(([id, list]) => {
    const sorted = [...list].sort((a, b) => (a.agent === "market" ? -1 : 1) - (b.agent === "market" ? -1 : 1));
    return {
      id,
      question: (sorted.find((r) => r.agent === "market") ?? sorted[0]!).question.replace(/^\[prodotti\] /, ""),
      date: sorted.map((r) => r.date).sort().at(-1) ?? "",
      text: sorted.map((r) => r.text).join("\n\n━━━━━━━━━━\n\n"),
    };
  });
}
