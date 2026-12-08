import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { ExternalLink, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { useBusiness } from "@/features/business/provider";
import { getOpportunities, setOpportunityStatus } from "@/features/business/manager.functions";
import { startCommerceWorkflow } from "@/features/commerce/pipeline.functions";
import { euro, logChange, newId } from "@/features/business/model";
import type { Economics } from "@/features/business/economics";
import type { VerifiedFact } from "@/features/business/sourcing";
import { pricesFresh } from "@/features/business/sourcing";
import { CHANNELS } from "@/features/channels/catalog";
import { Button } from "@/components/ui/button";
import { Panel, Empty } from "./shared";
import { ManualData } from "./manual-data";

type Rows = Extract<Awaited<ReturnType<typeof getOpportunities>>, { ok: true }>["rows"];
type Facts = {
  description?: string;
  salePrice?: { value: number | null; status: string; method: string };
  competitors?: { seller: string; price: VerifiedFact }[];
  demand?: { level: string };
  trend?: { level: string };
  competition?: { level: string };
  recommendedChannels?: string[];
};
type OfferFacts = { price: VerifiedFact; moq: VerifiedFact; shippingCost: VerifiedFact; deliveryDays: VerifiedFact; availability: string };

const money = (n: number | null | undefined) => (n === null || n === undefined ? "non calcolabile" : euro(n));
const fact = (f: VerifiedFact | undefined, fmt: (v: number) => string) =>
  f?.status === "verificato" ? (
    <span title={`“${f.quote}”`}>{fmt(f.value!)} <em className="not-italic text-emerald-400">verificato</em></span>
  ) : (
    <span className="text-muted-foreground">mancante{f?.reason ? ` · ${f.reason}` : ""}</span>
  );
const level = (v?: string) => (v ? v.charAt(0).toUpperCase() + v.slice(1) : "Sconosciuta");

/** Real opportunities saved by the Products and suppliers agent. Decisions stay internal. */
export function RealOpportunities() {
  const { demo, user, change, busy } = useBusiness();
  const load = useServerFn(getOpportunities);
  const setStatus = useServerFn(setOpportunityStatus);
  const start = useServerFn(startCommerceWorkflow);
  async function begin(id: string) {
    setPending(id);
    try {
      const r = await start({ data: { opportunityId: id } });
      if (r.ok) toast.success("Processo commerciale avviato. Seguilo in Automazioni: nessuna azione esterna.");
      else toast.error(r.error);
    } catch {
      toast.error("Processo non avviato. Riprova.");
    } finally {
      setPending("");
    }
  }
  const [rows, setRows] = useState<Rows | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState("");
  const refresh = useCallback(() => {
    load()
      .then((r) => (r.ok ? (setRows(r.rows), setError("")) : setError(r.error)))
      .catch(() => setError("Opportunità non disponibili. Riprova più tardi."));
  }, [load]);
  useEffect(() => {
    if (!demo && user) refresh();
  }, [demo, user, refresh]);
  if (demo || !user) return null;

  async function decide(o: Rows[number], status: "selezionata" | "scartata") {
    setPending(o.id);
    try {
      const r = await setStatus({ data: { id: o.id, status } });
      if (!r.ok) return void toast.error(r.error);
      const e = o.economics as unknown as Economics;
      const f = o.facts as Facts;
      if (status === "selezionata") {
        const offer = o.opportunity_offers[0]?.facts as OfferFacts | undefined;
        const saved = await change((s) => {
          const id = newId();
          const lvl = (v?: string) => (v === "alta" ? "Alta" : v === "bassa" ? "Bassa" : "Media");
          if (e.calculable && f.salePrice?.value)
            s.products.push({
              id,
              name: o.name,
              category: o.category,
              supplier: o.opportunity_offers[0]?.suppliers?.name ?? "",
              description: `Da opportunità reale (${o.classification}, affidabilità ${o.reliability_score}). Prezzi del ${(o.prices_checked_at ?? "").slice(0, 10)}: da riverificare prima di operare.`,
              purchase: offer?.price.value ?? 0,
              price: f.salePrice.value,
              shipping: offer?.shippingCost.value ?? 0,
              fees: (e.breakdown["commissione"] ?? 0) + (e.breakdown["pagamento"] ?? 0),
              marketing: 0,
              demand: lvl(f.demand?.level),
              competition: lvl(f.competition?.level),
              status: "Da approvare",
              stock: 0,
            });
          s.approvals.unshift({
            id: newId(),
            title: o.name,
            agent: "product",
            amount: 0,
            status: "In attesa",
            kind: "product",
            target: e.calculable && f.salePrice?.value ? id : "",
            date: new Date().toISOString().slice(0, 10),
          });
          return logChange(s, `Opportunità selezionata: ${o.name}`, "product", "Prodotti e fornitori · Decisione interna, nessuna azione esterna");
        });
        if (saved) toast.success("Opportunità selezionata: approvazione interna creata. Nessun acquisto o contatto.");
      } else toast.success("Opportunità scartata.");
      refresh();
    } finally {
      setPending("");
    }
  }

  return (
    <Panel
      title="Opportunità reali"
      subtitle="Dall'agente Prodotti e fornitori · fonti web reali · calcoli del sistema, non del modello"
      className="mt-5"
    >
      {error && <p className="px-[22px] pb-4 text-xs text-destructive">{error}</p>}
      {!rows ? (
        <p className="px-[22px] pb-6 text-xs text-muted-foreground"><LoaderCircle className="mr-2 inline animate-spin" size={14} />Caricamento…</p>
      ) : !rows.length ? (
        <Empty title="Nessuna opportunità reale. Chiedi al Manager AI di cercare prodotti e fornitori." />
      ) : (
        <div className="space-y-4 px-[22px] pb-6">
          {rows.map((o) => {
            const e = o.economics as unknown as Economics;
            const f = o.facts as Facts;
            const fresh = o.prices_checked_at ? pricesFresh(o.prices_checked_at) : false;
            return (
              <article key={o.id} className="rounded-md border border-border p-4 text-xs">
                <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-semibold">{o.name}</h3>
                    <p className="text-muted-foreground">
                      {o.category} · {o.business_model} · {o.classification} · stato: {o.status}
                      {!fresh && " · prezzi da riverificare (oltre 48 ore)"}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <div>Potenziale <strong>{o.potential_score}</strong>/100</div>
                    <div>Affidabilità <strong>{o.reliability_score}</strong>/100 · {o.reliability_class}</div>
                  </div>
                </div>
                {o.blockers.length > 0 && <p className="mt-2 text-amber-400">Da chiarire: {o.blockers.join("; ")}</p>}
                <div className="mt-3 grid gap-3 md:grid-cols-2">
                  <div className="min-w-0">
                    <h4 className="mb-1 font-semibold">Fornitori e offerte</h4>
                    {o.opportunity_offers.length ? (
                      o.opportunity_offers.map((of) => {
                        const x = of.facts as OfferFacts;
                        return (
                          <div key={of.id} className="mb-2 space-y-0.5">
                            <a href={of.source_url} target="_blank" rel="noreferrer noopener" className="inline-flex max-w-full items-center gap-1 truncate text-primary">
                              {of.suppliers?.name ?? of.source_url} <ExternalLink size={12} />
                            </a>
                            <div className="text-muted-foreground">{of.suppliers?.kind} · {of.suppliers?.verification}</div>
                            <div>Prezzo: {fact(x.price, euro)}</div>
                            <div>Quantità minima: {fact(x.moq, (v) => `${v} pz`)}</div>
                            <div>Spedizione: {fact(x.shippingCost, euro)}</div>
                            <div>Consegna: {fact(x.deliveryDays, (v) => `${v} giorni`)}</div>
                            <div>Disponibilità: {x.availability}</div>
                          </div>
                        );
                      })
                    ) : (
                      <p className="text-muted-foreground">Nessun fornitore documentato.</p>
                    )}
                    <h4 className="mb-1 mt-2 font-semibold">Concorrenti</h4>
                    {(f.competitors ?? []).map((c, i) => (
                      <div key={i}>{c.seller}: {fact(c.price, euro)}</div>
                    ))}
                    <p className="mt-1 text-muted-foreground">
                      Domanda {level(f.demand?.level)} · Tendenza {level(f.trend?.level)} · Concorrenza {level(f.competition?.level)}
                    </p>
                  </div>
                  <div className="min-w-0">
                    <h4 className="mb-1 font-semibold">Margini (calcolo deterministico)</h4>
                    <div>Prezzo di vendita: {money(f.salePrice?.value)} {f.salePrice && <span className="text-muted-foreground">({f.salePrice.status}: {f.salePrice.method})</span>}</div>
                    <div>Contributo unitario: {money(e.contribution)}{e.marginPct !== null && ` (${e.marginPct}%)`}</div>
                    <div>Prezzo di pareggio: {money(e.breakEvenGross)}</div>
                    <div>Scenario pessimista: {money(e.pessimisticContribution)}</div>
                    <div>Capitale iniziale: {money(e.initialCapital)} {e.budgetCompatible === null ? "" : e.budgetCompatible ? "· nel budget" : "· oltre il budget"}</div>
                    {e.missing.length > 0 && <div className="text-muted-foreground">Mancano: {e.missing.join(", ")}</div>}
                    <h4 className="mb-1 mt-2 font-semibold">Marketplace</h4>
                    <ul className="space-y-0.5">
                      {o.channel_assessments.map((c) => (
                        <li key={c.channel}>
                          <strong>{CHANNELS.find((x) => x.id === c.channel)?.name ?? c.channel}</strong>: {c.status} · integrazione {c.technical_status}
                          <span className="block text-muted-foreground">{c.reason}{c.rule_checked_at ? ` (regola del ${c.rule_checked_at})` : ""}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
                {(o.risks.length > 0 || o.alternatives.length > 0) && (
                  <p className="mt-2 text-muted-foreground">
                    {o.risks.length > 0 && `Rischi: ${o.risks.join("; ")}. `}
                    {o.alternatives.length > 0 && `Alternative: ${o.alternatives.join("; ")}.`}
                  </p>
                )}
                {o.status !== "scartata" && (
                  <ManualData id={o.id} saved={(o.facts as { manual?: Parameters<typeof ManualData>[0]["saved"] }).manual} onSaved={refresh} />
                )}
                {o.status === "proposta" && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button size="sm" disabled={busy || pending === o.id || o.classification === "esclusa"} onClick={() => decide(o, "selezionata")}>
                      Seleziona per approvazione
                    </Button>
                    <Button size="sm" variant="outline" disabled={busy || pending === o.id} onClick={() => decide(o, "scartata")}>
                      Scarta
                    </Button>
                  </div>
                )}
                {o.status === "selezionata" && (
                  <Button size="sm" className="mt-3" disabled={busy || pending === o.id} onClick={() => begin(o.id)}>
                    Avvia processo commerciale
                  </Button>
                )}
              </article>
            );
          })}
        </div>
      )}
    </Panel>
  );
}
