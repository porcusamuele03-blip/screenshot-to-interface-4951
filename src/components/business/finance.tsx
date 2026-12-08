import { useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import {
  Plus,
  Download,
  TrendingUp,
  TrendingDown,
  Wallet,
  ShieldCheck,
  ArrowRight,
} from "lucide-react";
import { toast } from "sonner";
import { useBusiness } from "@/features/business/provider";
import { metrics, euro, compactEuro, newId, logChange } from "@/features/business/model";
import { Button } from "@/components/ui/button";
import { Panel, PageHeading, Modal, Empty, PeriodSelect, exportCsv } from "./shared";
import { FinancialChart } from "./dashboard";
// A contribution is the owner's own money entering the business: never revenue, never profit.
const LEDGER = {
  revenue: { label: "Ricavo", sign: "+" },
  expense: { label: "Spesa", sign: "−" },
  capital: { label: "Conferimento", sign: "+" },
  withdrawal: { label: "Prelievo", sign: "−" },
} as const;

export function Finance() {
  const { state, change, busy, demo } = useBusiness();
  const [add, setAdd] = useState(false);
  const [type, setType] = useState("all");
  const m = metrics(state);
  const rows = state.ledger
    .filter((r) => type === "all" || r.type === type)
    .sort((a, b) => b.date.localeCompare(a.date));
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const amount = Number(f.get("amount"));
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error("Inserisci un importo positivo.");
      return;
    }
    if (
      await change((s) => {
        s.ledger.push({
          id: newId(),
          type:
            (["revenue", "expense", "capital", "withdrawal"] as const).find(
              (t) => t === f.get("type"),
            ) ?? "expense",
          amount,
          date: String(f.get("date")),
          category: String(f.get("category")),
          description: String(f.get("description")),
        });
        return logChange(
          s,
          "Movimento finanziario registrato",
          "finance",
          "Registrazione manuale, non un pagamento",
        );
      })
    ) {
      setAdd(false);
      toast.success("Movimento registrato. Nessun pagamento eseguito.");
    }
  }
  return (
    <>
      <PageHeading
        title="Centro finanziario"
        subtitle="Numeri trasparenti, budget protetto e ogni movimento tracciato."
        action={
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="icon"
              title="Esporta movimenti"
              aria-label="Esporta movimenti"
              onClick={() =>
                exportCsv(`movimenti-${demo ? "demo" : "reali"}.csv`, [
                  ["Fonte", demo ? "DEMO" : "Registrazione manuale"],
                  ["Data", "Tipo", "Categoria", "Descrizione", "Importo"],
                  ...rows.map((r) => [
                    r.date,
                    LEDGER[r.type].label,
                    r.category,
                    r.description,
                    r.amount,
                  ]),
                ])
              }
            >
              <Download />
            </Button>
            <Button onClick={() => setAdd(true)}>
              <Plus />
              Registra movimento
            </Button>
          </div>
        }
      />
      <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[
          ["Ricavi", m.revenue, TrendingUp],
          ["Spese", m.expenses, TrendingDown],
          ["Risultato operativo", m.profit, Wallet],
          ["Budget disponibile", m.available, ShieldCheck],
        ].map(([title, value, icon]) => {
          const Icon = icon as typeof Wallet;
          return (
            <div key={String(title)} className="panel metric-card">
              <div className="metric-label">
                <span>{String(title)}</span>
                <Icon size={17} />
              </div>
              <strong className="metric-number block">{compactEuro(Number(value))}</strong>
              <p className="metric-foot">
                {title === "Risultato operativo"
                  ? "Imposte escluse · costi inseriti"
                  : "Calcolato dai registri"}
              </p>
            </div>
          );
        })}
      </div>
      <div className="mt-5 grid gap-5 lg:grid-cols-[1.8fr_1fr]">
        <Panel
          title="Evoluzione del risultato operativo"
          subtitle="Ricavi meno costi registrati · non include imposte non inserite"
        >
          <FinancialChart onlyProfit />
        </Panel>
        <Panel title="Allocazione delle spese">
          <div className="space-y-5 px-[22px] pb-6">
            {Array.from(
              new Set(state.ledger.filter((r) => r.type === "expense").map((r) => r.category)),
            ).map((category) => {
              const amount = state.ledger
                .filter((r) => r.type === "expense" && r.category === category)
                .reduce((s, r) => s + r.amount, 0);
              return (
                <div key={category}>
                  <div className="mb-2 flex justify-between text-xs">
                    <span className="text-muted-foreground">{category}</span>
                    <span>{euro(amount)}</span>
                  </div>
                  <div className="budget-track">
                    <progress value={amount} max={m.expenses || 1} />
                  </div>
                </div>
              );
            })}
            {!m.expenses && (
              <p className="py-8 text-center text-xs text-muted-foreground">
                Nessuna spesa registrata.
              </p>
            )}
            <div className="border-t border-border pt-4 text-xs text-muted-foreground">
              Limite per operazione:{" "}
              <strong className="text-foreground">{euro(state.settings.operationLimit)}</strong>
            </div>
            <Button asChild variant="link" size="sm" className="px-0">
              <Link to="/impostazioni">
                Modifica limiti con approvazione <ArrowRight />
              </Link>
            </Button>
          </div>
        </Panel>
      </div>
      <Panel
        title="Registro movimenti"
        subtitle="Registri interni · Nessuna banca o piattaforma di pagamento collegata"
        className="mt-5"
        action={
          <select
            value={type}
            aria-label="Tipo di movimento"
            onChange={(e) => setType(e.target.value)}
            className="control-input w-auto text-xs"
          >
            <option value="all">Tutti i movimenti</option>
            <option value="revenue">Ricavi</option>
            <option value="expense">Spese</option>
            <option value="capital">Conferimenti</option>
            <option value="withdrawal">Prelievi</option>
          </select>
        }
      >
        {rows.length ? (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Descrizione</th>
                  <th>Categoria</th>
                  <th>Tipo</th>
                  <th>Importo</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 50).map((r) => (
                  <tr key={r.id}>
                    <td className="text-muted-foreground">{r.date}</td>
                    <td>{r.description}</td>
                    <td className="text-muted-foreground">{r.category}</td>
                    <td>
                      <span
                        className={`status ${LEDGER[r.type].sign === "+" ? "status-running" : "status-waiting"}`}
                      >
                        {LEDGER[r.type].label}
                      </span>
                    </td>
                    <td
                      className={LEDGER[r.type].sign === "+" ? "text-success" : "text-foreground"}
                    >
                      {LEDGER[r.type].sign} {euro(r.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title="Nessun movimento registrato." />
        )}
      </Panel>
      <Modal
        open={add}
        onClose={() => setAdd(false)}
        title="Registra un movimento"
        description="Registrazione contabile manuale. Non effettua pagamenti né verifica incassi."
      >
        <form onSubmit={submit} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div className="form-field">
              <label>Tipo</label>
              <select name="type">
                <option value="revenue">Ricavo</option>
                <option value="expense">Spesa</option>
                <option value="capital">Conferimento di capitale</option>
                <option value="withdrawal">Prelievo</option>
              </select>
            </div>
            <div className="form-field">
              <label>Importo (€)</label>
              <input name="amount" type="number" min=".01" step=".01" required />
            </div>
          </div>
          <div className="form-field">
            <label>Data</label>
            <input
              name="date"
              type="date"
              required
              defaultValue={new Date().toISOString().slice(0, 10)}
            />
          </div>
          <div className="form-field">
            <label>Categoria</label>
            <select name="category">
              {[
                "Vendite",
                "Prodotti",
                "Marketing",
                "Operatività",
                "Spedizioni",
                "Commissioni",
                "Imposte",
                "Altro",
              ].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label>Descrizione / riferimento</label>
            <input name="description" required maxLength={200} />
          </div>
          <Button type="submit" disabled={busy} className="w-full">
            Salva registrazione
          </Button>
        </form>
      </Modal>
    </>
  );
}
export function Reports() {
  const { state, demo } = useBusiness();
  const [from, setFrom] = useState(demo ? "2026-11-01" : "2026-12-01");
  const [to, setTo] = useState("2026-12-03");
  const [cadence, setCadence] = useState("Mensile");
  const filtered = {
    ...state,
    ledger: state.ledger.filter((r) => r.date >= from && r.date <= to),
    orders: state.orders.filter((r) => r.date >= from && r.date <= to),
  };
  const m = metrics(filtered);
  const exportReport = () =>
    exportCsv(`report-${demo ? "demo" : "reale"}.csv`, [
      ["Fonte", demo ? "DEMO" : "Registri manuali aziendali"],
      ["Dal", from],
      ["Al", to],
      ["Ricavi", m.revenue],
      ["Spese", m.expenses],
      ["Risultato operativo (imposte escluse)", m.profit],
      ["Ordini", m.orders],
      ["Clienti unici", m.customers],
    ]);
  return (
    <>
      <PageHeading
        title="Report e analisi"
        subtitle="La performance del business, misurata sui tuoi registri."
        action={
          <Button variant="outline" onClick={exportReport}>
            <Download />
            Esporta report
          </Button>
        }
      />
      <div className="mt-6 flex flex-wrap items-end gap-4">
        <div className="form-field">
          <label>Dal</label>
          <input
            aria-label="Data inizio report"
            type="date"
            value={from}
            max={to}
            onChange={(e) => setFrom(e.target.value)}
          />
        </div>
        <div className="form-field">
          <label>Al</label>
          <input
            aria-label="Data fine report"
            type="date"
            value={to}
            min={from}
            onChange={(e) => setTo(e.target.value)}
          />
        </div>
        <div className="form-field">
          <label>Intervallo</label>
          <select
            aria-label="Intervallo report"
            value={cadence}
            onChange={(e) => {
              setCadence(e.target.value);
              const end = new Date(`${to}T12:00:00`);
              if (e.target.value === "Giornaliero") setFrom(to);
              else if (e.target.value === "Settimanale") {
                end.setDate(end.getDate() - 6);
                setFrom(end.toISOString().slice(0, 10));
              } else setFrom(`${to.slice(0, 7)}-01`);
            }}
          >
            {["Giornaliero", "Settimanale", "Mensile"].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </div>
      </div>
      <div className="mt-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[
          ["Ricavi", compactEuro(m.revenue)],
          ["Risultato operativo", compactEuro(m.profit)],
          ["Ordini", m.orders],
          ["Clienti unici", m.customers],
        ].map(([label, value]) => (
          <div key={String(label)} className="panel metric-card">
            <span className="text-xs text-muted-foreground">{label}</span>
            <strong className="metric-number block">{value}</strong>
          </div>
        ))}
      </div>
      <Panel
        title="Performance dei prodotti"
        className="mt-5"
        subtitle={`Ordini tra ${from} e ${to} · Importi registrati, non pagamenti verificati`}
      >
        {filtered.orders.length ? (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Prodotto</th>
                  <th>Ordini</th>
                  <th>Valore ordini</th>
                </tr>
              </thead>
              <tbody>
                {Array.from(new Set(filtered.orders.map((o) => o.product))).map((name) => {
                  const orders = filtered.orders.filter((o) => o.product === name);
                  return (
                    <tr key={name}>
                      <td>{name}</td>
                      <td>{orders.length}</td>
                      <td>{euro(orders.reduce((s, o) => s + o.total, 0))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title="Nessun ordine nel periodo selezionato." />
        )}
      </Panel>
      <div className="mt-5 grid gap-5 md:grid-cols-2">
        <Panel
          title="Performance agenti"
          subtitle="Stati registrati manualmente; non misura esecuzioni di un modello AI."
        >
          <div className="space-y-4 px-[22px] pb-6">
            {["In corso", "Completata", "In attesa"].map((v) => (
              <div key={v} className="flex justify-between text-xs">
                <span className="text-muted-foreground">Attività {v.toLowerCase()}</span>
                <span>
                  {
                    state.tasks.filter((t) => t.status === v && t.date >= from && t.date <= to)
                      .length
                  }
                </span>
              </div>
            ))}
          </div>
        </Panel>
        <Panel title="Performance marketing" subtitle="Nessuna piattaforma pubblicitaria collegata">
          <div className="px-[22px] pb-6">
            <p className="text-xs text-muted-foreground">Costi marketing registrati nel periodo</p>
            <strong className="mt-3 block font-display text-2xl">
              {euro(
                filtered.ledger
                  .filter((r) => r.type === "expense" && r.category === "Marketing")
                  .reduce((s, r) => s + r.amount, 0),
              )}
            </strong>
            <p className="mt-4 text-xs text-warning">
              ROAS e crescita: non disponibili senza dati di campagne e periodi confrontabili.
            </p>
          </div>
        </Panel>
      </div>
    </>
  );
}
