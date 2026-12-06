import { z } from "zod";
import { normalizeText, type ResearchSource } from "./research";
import { known, missing, type Input, type Economics } from "./economics";
import { assessChannels, recommendedChannels, type ChannelAssessment } from "@/features/channels/assess";
import type { BusinessModel, SupplierType } from "@/features/channels/types";
import {
  classify,
  potentialScore,
  reliabilityClass,
  reliabilityScore,
  RECOMMEND_MIN_RELIABILITY,
  type Classification,
  type Level,
} from "./reliability";
import { FRESHNESS } from "@/features/agents/registry";

// Single source of truth for the product agent output: prompt and server normalization.
export const SOURCING_LIMITS = {
  products: 5,
  offers: 3,
  competitors: 4,
  risks: 5,
  alternatives: 3,
  unknowns: 8,
  limits: 8,
  textChars: 300,
  summaryChars: 1500,
  quoteChars: 300,
} as const;
const S = SOURCING_LIMITS;

export const sourcingLimitsPrompt = `Limiti obbligatori: al massimo ${S.products} prodotti; per prodotto al massimo ${S.offers} offerte di fornitori, ${S.competitors} prezzi di concorrenti, ${S.risks} rischi e ${S.alternatives} alternative; al massimo ${S.unknowns} voci in "unknowns" e ${S.limits} in "limits"; testi al massimo ${S.textChars} caratteri, "summary" al massimo ${S.summaryChars}, ogni "quote" al massimo ${S.quoteChars}.`;

const fact = z.object({
  value: z.number().nullable(),
  currency: z.string(),
  quote: z.string(),
  sourceId: z.number().int(),
});
export type RawFact = z.infer<typeof fact>;
const levels = ["alta", "media", "bassa", "sconosciuta"] as const;
const supplierTypes = ["grossista", "produttore", "piattaforma dropshipping", "rivenditore", "sconosciuto"] as const;
const signal = z.object({ level: z.string(), quote: z.string(), sourceId: z.number().int() });

const rawProduct = z.object({
  name: z.string().min(1),
  category: z.string(),
  description: z.string(),
  offers: z.array(
    z.object({
      supplierName: z.string(),
      supplierType: z.string(),
      sourceId: z.number().int(),
      price: fact,
      moq: fact,
      shippingCost: fact,
      deliveryDays: fact,
      availability: z.object({ text: z.string(), quote: z.string() }),
    }),
  ),
  competitors: z.array(z.object({ seller: z.string(), price: fact })),
  demand: signal,
  trend: signal,
  competition: signal,
  returnRisk: z.string(),
  complianceIssue: z.boolean(),
  complianceNote: z.string(),
  risks: z.array(z.string()),
  alternatives: z.array(z.string()),
});
export const rawSourcingSchema = z.object({
  summary: z.string(),
  products: z.array(rawProduct),
  unknowns: z.array(z.string()),
  limits: z.array(z.string()),
});
export type RawSourcing = z.infer<typeof rawSourcingSchema>;

const factJson = {
  type: "object",
  additionalProperties: false,
  properties: {
    value: { type: ["number", "null"] },
    currency: { type: "string" },
    quote: { type: "string" },
    sourceId: { type: "integer" },
  },
  required: ["value", "currency", "quote", "sourceId"],
} as const;
const signalJson = {
  type: "object",
  additionalProperties: false,
  properties: { level: { type: "string" }, quote: { type: "string" }, sourceId: { type: "integer" } },
  required: ["level", "quote", "sourceId"],
} as const;
const strArr = { type: "array", items: { type: "string" } } as const;
export const sourcingJsonSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    summary: { type: "string" },
    unknowns: strArr,
    limits: strArr,
    products: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          name: { type: "string" },
          category: { type: "string" },
          description: { type: "string" },
          offers: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              properties: {
                supplierName: { type: "string" },
                supplierType: { type: "string", enum: supplierTypes },
                sourceId: { type: "integer" },
                price: factJson,
                moq: factJson,
                shippingCost: factJson,
                deliveryDays: factJson,
                availability: {
                  type: "object",
                  additionalProperties: false,
                  properties: { text: { type: "string" }, quote: { type: "string" } },
                  required: ["text", "quote"],
                },
              },
              required: ["supplierName", "supplierType", "sourceId", "price", "moq", "shippingCost", "deliveryDays", "availability"],
            },
          },
          competitors: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              properties: { seller: { type: "string" }, price: factJson },
              required: ["seller", "price"],
            },
          },
          demand: signalJson,
          trend: signalJson,
          competition: signalJson,
          returnRisk: { type: "string", enum: levels },
          complianceIssue: { type: "boolean" },
          complianceNote: { type: "string" },
          risks: strArr,
          alternatives: strArr,
        },
        required: ["name", "category", "description", "offers", "competitors", "demand", "trend", "competition", "returnRisk", "complianceIssue", "complianceNote", "risks", "alternatives"],
      },
    },
  },
  required: ["summary", "products", "unknowns", "limits"],
} as const;

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** Trims oversize output to SOURCING_LIMITS, recording each cut. */
export function normalizeSourcing(raw: RawSourcing) {
  const truncations: string[] = [];
  const lim = <T,>(a: T[], n: number, label: string) => {
    if (a.length > n) truncations.push(`${label}: ${a.length} > ${n}`);
    return a.slice(0, n);
  };
  const q = (f: RawFact): RawFact => ({ ...f, quote: f.quote.length > S.quoteChars ? "" : f.quote });
  return {
    truncations,
    data: {
      summary: cut(raw.summary, S.summaryChars),
      unknowns: lim(raw.unknowns, S.unknowns, "unknowns").map((u) => cut(u, S.textChars)),
      limits: lim(raw.limits, S.limits, "limits").map((u) => cut(u, S.textChars)),
      products: lim(raw.products, S.products, "products").map((p) => ({
        ...p,
        name: cut(p.name, 120),
        category: cut(p.category, 80),
        description: cut(p.description, S.textChars),
        offers: lim(p.offers, S.offers, `offers(${p.name})`).map((o) => ({
          ...o,
          supplierName: cut(o.supplierName, 120),
          price: q(o.price),
          moq: q(o.moq),
          shippingCost: q(o.shippingCost),
          deliveryDays: q(o.deliveryDays),
        })),
        competitors: lim(p.competitors, S.competitors, `competitors(${p.name})`).map((c) => ({ ...c, price: q(c.price) })),
        risks: lim(p.risks, S.risks, "risks").map((r) => cut(r, S.textChars)),
        alternatives: lim(p.alternatives, S.alternatives, "alternatives").map((r) => cut(r, 120)),
      })),
    },
  };
}

export type FactKind = "price" | "count" | "days";
export type VerifiedFact = {
  status: "verificato" | "mancante";
  value: number | null;
  quote: string;
  sourceUrl: string | null;
  reason: string;
};

function numberForms(n: number) {
  const forms = new Set<string>();
  const fixed = n.toFixed(2);
  forms.add(fixed);
  forms.add(fixed.replace(".", ","));
  if (Number.isInteger(n)) forms.add(String(n));
  const one = n.toFixed(1);
  forms.add(one);
  forms.add(one.replace(".", ","));
  return [...forms];
}

/**
 * A fact is verified only when its quote is in the cited excerpt, the quote contains
 * the number, and currency/unit/context match. Otherwise it is "mancante" — never a guess.
 */
export function verifyFact(f: RawFact, kind: FactKind, sources: ResearchSource[]): VerifiedFact {
  const no = (reason: string): VerifiedFact => ({ status: "mancante", value: null, quote: "", sourceUrl: null, reason });
  if (f.value === null || !Number.isFinite(f.value) || f.value < 0) return no("valore non indicato");
  const src = sources.find((s) => s.id === f.sourceId);
  if (!src) return no("fonte non valida");
  const quote = f.quote.trim();
  if (quote.length < 3) return no("citazione assente");
  if (!normalizeText(src.excerpt).includes(normalizeText(quote))) return no("citazione non presente nella fonte");
  const flat = quote.replace(/\s/g, "");
  if (!numberForms(f.value).some((n) => flat.includes(n))) return no("numero non presente nella citazione");
  const low = quote.toLowerCase();
  if (kind === "price") {
    if (f.currency.toUpperCase() !== "EUR") return no(`valuta ${f.currency || "non indicata"} non in euro`);
    if (!/€|eur/i.test(quote)) return no("valuta non indicata nella citazione");
  }
  if (kind === "days" && !/giorn|day|lavorativ|business/.test(low)) return no("unità di tempo assente nella citazione");
  if (kind === "count" && !/min|moq|pz|pezz|unit|pcs|quantit/.test(low)) return no("quantità minima non esplicita nella citazione");
  return { status: "verificato", value: f.value, quote, sourceUrl: src.url, reason: "" };
}

export function domainOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

const asLevel = (v: string): Level => ((levels as readonly string[]).includes(v) ? (v as Level) : "sconosciuta");
function verifiedSignal(s: { level: string; quote: string; sourceId: number }, sources: ResearchSource[]) {
  const src = sources.find((x) => x.id === s.sourceId);
  const ok = !!src && s.quote.trim().length >= 3 && normalizeText(src.excerpt).includes(normalizeText(s.quote));
  return { level: ok ? s.level : "sconosciuta", quote: ok ? s.quote : "", sourceUrl: ok ? src!.url : null };
}

const median = (xs: number[]) => {
  const a = [...xs].sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m]! : (a[m - 1]! + a[m]!) / 2;
};

export type CommerceSettings = {
  model: BusinessModel;
  budget: number;
  vatRate: number; // percent
  purchaseVatDeductible: boolean;
  returnRate: number; // percent
  fixedMonthly: number | null;
};

export type EvaluatedOpportunity = {
  name: string;
  category: string;
  description: string;
  businessModel: BusinessModel;
  offers: Array<{
    supplierName: string;
    supplierType: SupplierType;
    supplierUrl: string;
    supplierDomain: string;
    supplierVerified: boolean;
    price: VerifiedFact;
    moq: VerifiedFact;
    shippingCost: VerifiedFact;
    deliveryDays: VerifiedFact;
    availability: string;
  }>;
  competitors: Array<{ seller: string; price: VerifiedFact }>;
  salePrice: { value: number | null; status: "verificato" | "stima" | "mancante"; method: string };
  demand: ReturnType<typeof verifiedSignal>;
  trend: ReturnType<typeof verifiedSignal>;
  competition: ReturnType<typeof verifiedSignal>;
  risks: string[];
  complianceIssue: boolean;
  complianceNote: string;
  alternatives: string[];
  economics: Economics;
  channels: ChannelAssessment[];
  recommendedChannels: string[];
  potential: { score: number; reasons: string[] };
  reliability: { score: number; reasons: string[]; label: string };
  classification: Classification;
  blockers: string[];
  checkedAt: string;
};

/** Deterministic evaluation of one AI-extracted product against its sources. */
export function evaluateProduct(
  p: RawSourcing["products"][number],
  sources: ResearchSource[],
  settings: CommerceSettings,
  now = new Date(),
): EvaluatedOpportunity {
  const offers = p.offers.flatMap((o) => {
    const src = sources.find((s) => s.id === o.sourceId);
    if (!src) return []; // a supplier must come from a real source URL
    const price = verifyFact(o.price, "price", sources);
    const moq = verifyFact(o.moq, "count", sources);
    const shippingCost = verifyFact(o.shippingCost, "price", sources);
    const deliveryDays = verifyFact(o.deliveryDays, "days", sources);
    const type = ((supplierTypes as readonly string[]).includes(o.supplierType) ? o.supplierType : "sconosciuto") as SupplierType;
    const onOwnPage = [price, moq].some((f) => f.status === "verificato" && f.sourceUrl === src.url);
    const avail = o.availability.quote && normalizeText(src.excerpt).includes(normalizeText(o.availability.quote)) ? o.availability.text : "non documentata";
    return [{
      supplierName: o.supplierName || domainOf(src.url),
      supplierType: type,
      supplierUrl: src.url,
      supplierDomain: domainOf(src.url),
      // Retailers are not valid dropshipping suppliers, whatever the page shows.
      supplierVerified: onOwnPage && ["grossista", "produttore", "piattaforma dropshipping"].includes(type),
      price, moq, shippingCost, deliveryDays,
      availability: cut(avail, 200),
    }];
  });
  // Cheapest offer with a verified price drives the economics.
  const best = offers.filter((o) => o.price.status === "verificato").sort((a, b) => a.price.value! - b.price.value!)[0] ?? offers[0];
  const competitors = p.competitors.map((c) => ({ seller: cut(c.seller, 120), price: verifyFact(c.price, "price", sources) }));
  const prices = competitors.filter((c) => c.price.status === "verificato").map((c) => c.price.value!);
  const salePrice: EvaluatedOpportunity["salePrice"] =
    prices.length >= 2
      ? { value: Math.round(median(prices) * 100) / 100, status: "stima", method: `Mediana di ${prices.length} prezzi di concorrenti verificati` }
      : prices.length === 1
        ? { value: prices[0]!, status: "verificato", method: "Unico prezzo di concorrente verificato" }
        : { value: null, status: "mancante", method: "Nessun prezzo di vendita verificato" };
  const asInput = (f: VerifiedFact | undefined): Input => (f && f.status === "verificato" ? known(f.value!) : missing());
  const base = {
    salePriceGross: salePrice.value === null ? missing() : known(salePrice.value, salePrice.status === "stima" ? "stima" : "verificato"),
    purchaseUnit: asInput(best?.price),
    purchaseIncludesVat: true,
    shippingToCustomer: asInput(best?.shippingCost),
    moq: asInput(best?.moq),
    vatRate: settings.vatRate / 100,
    purchaseVatDeductible: settings.purchaseVatDeductible,
    returnRate: settings.returnRate / 100,
    otherUnitCosts: 0,
    fixedMonthly: settings.fixedMonthly,
    expectedMonthlyUnits: null,
    budget: settings.budget,
  };
  const channels = assessChannels(base, settings.model, best?.supplierType ?? "sconosciuto");
  const rec = recommendedChannels(channels);
  const lead = rec[0]?.economics ?? channels.find((c) => c.status !== "escluso")?.economics ?? channels[0]!.economics;
  const demand = verifiedSignal(p.demand, sources);
  const trend = verifiedSignal(p.trend, sources);
  const competition = verifiedSignal(p.competition, sources);
  const delivery = best?.deliveryDays.status === "verificato" ? best.deliveryDays.value : null;
  const potential = potentialScore({
    marginPct: lead.marginPct,
    demand: asLevel(demand.level),
    trend: (["crescente", "stabile", "calante"].includes(trend.level) ? trend.level : "sconosciuta") as "crescente",
    competition: asLevel(competition.level),
    budgetCompatible: lead.budgetCompatible,
    deliveryDays: delivery,
    returnRisk: asLevel(p.returnRisk),
    complianceIssue: p.complianceIssue,
  });
  const essentials = [best?.price, best?.shippingCost, best?.moq, best?.deliveryDays];
  const cited = new Set<string>([
    ...offers.map((o) => o.supplierUrl),
    ...competitors.flatMap((c) => (c.price.sourceUrl ? [c.price.sourceUrl] : [])),
    ...[demand, trend, competition].flatMap((s) => (s.sourceUrl ? [s.sourceUrl] : [])),
  ]);
  const citedSources = sources.filter((s) => cited.has(s.url));
  const yearAgo = new Date(now);
  yearAgo.setFullYear(yearAgo.getFullYear() - 1);
  const recent = citedSources.filter((s) => s.publishedAt && new Date(s.publishedAt) >= yearAgo).length;
  const rel = reliabilityScore({
    essentialVerified: essentials.filter((f) => f?.status === "verificato").length + (salePrice.value !== null ? 1 : 0),
    essentialTotal: 5,
    distinctDomains: new Set([...cited].map(domainOf)).size,
    datedRecentShare: citedSources.length ? recent / citedSources.length : 0,
    supplierVerified: !!best?.supplierVerified,
  });
  const { classification, blockers } = classify({
    contribution: lead.contribution,
    budgetCompatible: lead.budgetCompatible,
    supplierVerified: !!best?.supplierVerified,
    complianceIssue: p.complianceIssue,
    compatibleChannels: rec.length,
    pendingChannels: channels.filter((c) => c.status === "da verificare").length,
    essentialMissing: lead.missing.filter((m) => !m.includes("commission") && !m.includes("pagamento")),
    reliability: rel.score,
    pricesFresh: true,
  });
  return {
    name: p.name,
    category: p.category,
    description: p.description,
    businessModel: settings.model,
    offers,
    competitors,
    salePrice,
    demand,
    trend,
    competition,
    risks: p.risks,
    complianceIssue: p.complianceIssue,
    complianceNote: cut(p.complianceNote, S.textChars),
    alternatives: p.alternatives,
    economics: lead,
    channels,
    recommendedChannels: rec.map((c) => c.name),
    potential,
    reliability: { ...rel, label: reliabilityClass(rel.score) },
    classification,
    blockers,
    checkedAt: now.toISOString(),
  };
}

export function pricesFresh(checkedAt: string, now = new Date()) {
  return now.getTime() - new Date(checkedAt).getTime() <= FRESHNESS.pricesHours * 3_600_000;
}

/** Manager comparison: only fresh, reliable, unblocked opportunities can be "the best". */
export function compareOpportunities<T extends { name: string; classification: string; potential: { score: number }; reliability: { score: number }; checkedAt: string }>(
  list: T[],
  now = new Date(),
) {
  const eligible = list
    .filter((o) => o.classification === "raccomandabile" && o.reliability.score >= RECOMMEND_MIN_RELIABILITY && pricesFresh(o.checkedAt, now))
    .sort((a, b) => b.potential.score - a.potential.score || b.reliability.score - a.reliability.score);
  const others = list
    .filter((o) => !eligible.includes(o) && o.classification !== "esclusa")
    .sort((a, b) => b.reliability.score - a.reliability.score);
  return { best: eligible[0] ?? null, ranked: eligible, toInvestigate: others, excluded: list.filter((o) => o.classification === "esclusa") };
}

const eur = (n: number | null) => (n === null ? "non calcolabile" : `${n.toFixed(2).replace(".", ",")} €`);
const factLine = (label: string, f: VerifiedFact, unit = "") =>
  f.status === "verificato"
    ? `${label}: ${unit === "€" ? eur(f.value) : `${f.value}${unit}`} (verificato — “${f.quote}” ${f.sourceUrl})`
    : `${label}: dato mancante (${f.reason})`;

export function formatProductReport(input: {
  summary: string;
  opportunities: EvaluatedOpportunity[];
  unknowns: string[];
  limits: string[];
  truncations: string[];
  sources: ResearchSource[];
  queries: string[];
  costEur: number;
  reused?: string[];
}) {
  const { opportunities: ops } = input;
  const cmp = compareOpportunities(ops);
  const block = (o: EvaluatedOpportunity) => {
    const e = o.economics;
    const offers = o.offers.length
      ? o.offers
          .map((f) =>
            [
              `  Fornitore: ${f.supplierName} (${f.supplierType}) — ${f.supplierUrl} — ${f.supplierVerified ? "pagina del fornitore con dato verificato" : "non sufficientemente verificato"}`,
              `   ${factLine("Prezzo", f.price, "€")}`,
              `   ${factLine("Quantità minima", f.moq)}`,
              `   ${factLine("Spedizione", f.shippingCost, "€")}`,
              `   ${factLine("Consegna", f.deliveryDays, " giorni")}`,
              `   Disponibilità: ${f.availability}`,
            ].join("\n"),
          )
          .join("\n")
      : "  Nessun fornitore documentato nelle fonti.";
    const comp = o.competitors.length
      ? o.competitors.map((c) => `  ${c.seller}: ${c.price.status === "verificato" ? `${eur(c.price.value)} (${c.price.sourceUrl})` : `dato mancante (${c.price.reason})`}`).join("\n")
      : "  Nessun prezzo di concorrenti documentato.";
    const ch = o.channels
      .map((c) => `  ${c.name}: ${c.status} — ${c.reason} · Integrazione: ${c.technical}${c.economics.calculable ? ` · Contributo ${eur(c.economics.contribution)}` : ""}`)
      .join("\n");
    return `■ ${o.name} — ${o.classification.toUpperCase()}
Potenziale commerciale: ${o.potential.score}/100 · Affidabilità dei dati: ${o.reliability.score}/100 (${o.reliability.label})
${o.blockers.length ? `Criteri bloccanti o da chiarire: ${o.blockers.join("; ")}\n` : ""}Offerte:
${offers}
Prezzi dei concorrenti:
${comp}
Prezzo di vendita usato: ${o.salePrice.value === null ? "mancante" : `${eur(o.salePrice.value)} (${o.salePrice.status}: ${o.salePrice.method})`}
Domanda: ${o.demand.level} · Tendenza: ${o.trend.level} · Concorrenza: ${o.competition.level}
Economia unitaria (${o.recommendedChannels[0] ?? "canale principale"}): contributo ${eur(e.contribution)}${e.marginPct !== null ? ` (${e.marginPct.toFixed(1).replace(".", ",")}% sul prezzo netto)` : ""}, pareggio ${eur(e.breakEvenGross)}, scenario pessimista ${eur(e.pessimisticContribution)}, capitale iniziale ${eur(e.initialCapital)}${e.budgetCompatible === null ? "" : e.budgetCompatible ? " (nel budget)" : " (oltre il budget)"}${e.missing.length ? `\n  Non calcolabile: mancano ${e.missing.join(", ")}` : ""}
Canali:
${ch}
Rischi: ${[...o.risks, ...(o.complianceIssue ? [o.complianceNote] : [])].join("; ") || "nessuno documentato"}
Alternative: ${o.alternatives.join("; ") || "nessuna"}`;
  };
  const sourceList = input.sources
    .map((s) => `[${s.id}] ${s.title || "Senza titolo"}\n    ${s.url}\n    Pubblicata: ${s.publishedAt ? s.publishedAt.slice(0, 10) : "data non indicata"} · Consultata: ${s.accessedAt.slice(0, 16).replace("T", " ")} UTC`)
    .join("\n");
  return `PRODOTTI E FORNITORI — RISULTATI REALI

SINTESI
${input.summary}

CONFRONTO DEL MANAGER
${cmp.best ? `Migliore opportunità: ${cmp.best.name} (potenziale ${cmp.best.potential.score}, affidabilità ${cmp.best.reliability.score}).` : `Nessuna opportunità raccomandabile: servono affidabilità di almeno ${RECOMMEND_MIN_RELIABILITY}, margine positivo, budget compatibile, fornitore verificato e un canale ammesso.`}
${cmp.toInvestigate.length ? `Da approfondire: ${cmp.toInvestigate.map((o) => o.name).join(", ")}.` : ""}
${cmp.excluded.length ? `Escluse: ${cmp.excluded.map((o) => o.name).join(", ")}.` : ""}

OPPORTUNITÀ
${ops.length ? ops.map(block).join("\n\n") : "Nessun prodotto documentato nelle fonti."}

INFORMAZIONI MANCANTI
${input.unknowns.map((u) => `- ${u}`).join("\n") || "- Nessuna indicata."}

FONTI CONSULTATE
${sourceList || "- Nessuna fonte."}
${input.reused?.length ? `\nINFORMAZIONI RIUTILIZZATE\n${input.reused.map((r) => `- ${r}`).join("\n")}\n` : ""}
RICERCHE ESEGUITE
${input.queries.map((q) => `- ${q}`).join("\n")}

LIMITI
${[...input.limits, ...(input.truncations.length ? [`Output ridotto ai limiti: ${input.truncations.join("; ")}.`] : []), "Margini e punteggi sono calcolati dal codice; IVA e resi sono parametri ipotetici configurabili.", "L'affidabilità legale e commerciale dei fornitori non è verificata: nessun fornitore è stato contattato.", `I prezzi vanno riverificati dopo ${FRESHNESS.pricesHours} ore e le regole dei marketplace prima di ogni operazione.`].map((l) => `- ${l}`).join("\n")}

CONSUMO
Ricerca web: ${input.costEur.toFixed(4)} € (${input.queries.length} query).

LIMITI OPERATIVI
Solo lettura di pagine pubbliche. Nessun acquisto, pagamento, pubblicazione, contatto con fornitori o impegno commerciale è stato effettuato.`;
}
