import { isFresh } from "@/features/agents/registry";

/**
 * Autonomous planning by the Manager, as pure rules: what to research next, how often,
 * and what to recommend. It never selects a product and never starts a commercial operation.
 */
export type AutoOpportunity = {
  id: string;
  name: string;
  status: string; // proposta | selezionata | scartata
  classification: string;
  potential: number;
  reliability: number;
  pricesCheckedAt: string | null;
  missing: string[];
};
export type AutonomyPlan = {
  tipo: "rivalutazione" | "fornitori_alternativi" | "nuova_ricerca";
  titolo: string;
  messaggio: string;
  dedupeKey: string;
};
const DAY = 86_400_000;
const q = (s: string) =>
  s
    .replace(/[«»"\n\r]/g, " ")
    .trim()
    .slice(0, 90);

export function planAutonomy(i: {
  now: Date;
  everyDays: number; // 0 = autonomous research off
  lastRunAt: string | null;
  force?: boolean; // owner asked explicitly: frequency is skipped, duplicates are not
  objective: string;
  model: string;
  budget: number;
  opportunities: AutoOpportunity[];
  usedKeys: string[]; // dedupe keys of every autonomous research already queued or done
}): AutonomyPlan | null {
  if (!i.force) {
    if (i.everyDays <= 0) return null;
    if (i.lastRunAt && i.now.getTime() - new Date(i.lastRunAt).getTime() < i.everyDays * DAY)
      return null;
  }
  const period = Math.floor(i.now.getTime() / (Math.max(1, i.everyDays) * DAY));
  const free = (k: string) => !i.usedKeys.includes(k);
  const live = i.opportunities.filter((o) => o.status !== "scartata");
  // 1. Obsolete data of an opportunity the owner cares about: re-evaluate before anything else.
  const stale = live
    .filter((o) => o.status === "selezionata" || o.classification !== "esclusa")
    .filter((o) => !o.pricesCheckedAt || !isFresh(o.pricesCheckedAt, "prices", i.now))
    .sort(
      (a, b) =>
        Number(b.status === "selezionata") - Number(a.status === "selezionata") ||
        b.potential - a.potential,
    )
    .find((o) => free(`auto:riv:${o.id}:${period}`));
  if (stale)
    return {
      tipo: "rivalutazione",
      titolo: `Rivalutazione · ${stale.name}`,
      dedupeKey: `auto:riv:${stale.id}:${period}`,
      messaggio: `Ricerca autonoma — rivalutazione. Verifica di nuovo per il prodotto «${q(stale.name)}» prezzo di acquisto all'ingrosso, costo di spedizione, disponibilità, quantità minima e prezzi di vendita dei concorrenti in Italia: i dati salvati hanno più di 48 ore.`,
    };
  // 2. Missing economic data: look once for alternative suppliers that document them.
  const gap = live
    .filter((o) => o.missing.length > 0)
    .sort((a, b) => b.potential - a.potential)
    .find((o) => free(`auto:alt:${o.id}`));
  if (gap)
    return {
      tipo: "fornitori_alternativi",
      titolo: `Fornitori alternativi · ${gap.name}`,
      dedupeKey: `auto:alt:${gap.id}`,
      messaggio: `Ricerca autonoma — fornitori alternativi. Per il prodotto «${q(gap.name)}» cerca grossisti o piattaforme dropshipping che spediscono in Italia e documentano: ${gap.missing.slice(0, 4).join(", ")}, oltre a prezzo unitario e quantità minima.`,
    };
  // 3. Otherwise a new market and product research, at most once per period.
  if (!free(`auto:new:${period}`)) return null;
  const known = i.opportunities.slice(0, 8).map((o) => q(o.name));
  return {
    tipo: "nuova_ricerca",
    titolo: "Nuove opportunità di prodotto",
    dedupeKey: `auto:new:${period}`,
    messaggio: `Ricerca autonoma — nuove opportunità. Individua prodotti adatti al modello ${i.model} in Italia con un budget commerciale di ${i.budget} €${i.objective ? `, coerenti con l'obiettivo «${q(i.objective)}»` : ""}. Cerca fornitori all'ingrosso con prezzo, spedizione e quantità minima documentati.${known.length ? ` Escludi i prodotti già analizzati: ${known.join("; ")}.` : ""}`,
  };
}

/** Recommendations for the owner, from saved scores only. Below 70 reliability nothing is called "best". */
export function recommendations(list: AutoOpportunity[], now = new Date()) {
  return list
    .filter((o) => o.status === "proposta")
    .sort((a, b) => b.reliability - a.reliability || b.potential - a.potential)
    .slice(0, 3)
    .map((o) => {
      const head = `${o.name}: potenziale ${o.potential}/100, affidabilità dei dati ${o.reliability}/100.`;
      if (o.classification === "esclusa")
        return `${head} Esclusa dai criteri bloccanti: non selezionarla.`;
      if (o.missing.length)
        return `${head} Mancano: ${o.missing.join(", ")}. Completa i dati nella scheda del prodotto o attendi la ricerca di fornitori alternativi.`;
      if (!o.pricesCheckedAt || !isFresh(o.pricesCheckedAt, "prices", now))
        return `${head} Prezzi da riverificare prima di decidere.`;
      return o.reliability >= 70
        ? `${head} Valutabile: puoi selezionarla tu per avviare il processo commerciale.`
        : `${head} Da approfondire: affidabilità sotto 70, non è una raccomandazione.`;
    });
}
