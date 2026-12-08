import { useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
} from "recharts";
import {
  ArrowUpRight,
  ArrowRight,
  TrendingUp,
  TrendingDown,
  Wallet,
  ShoppingCart,
  CircleHelp,
  Clock3,
  Sparkles,
  ShieldCheck,
  TriangleAlert,
  Download,
  Package,
  ChevronRight,
  Users,
  Target,
  Bot,
  Activity,
} from "lucide-react";
import { useBusiness } from "@/features/business/provider";
import { metrics, compactEuro, euro, agentDefinitions } from "@/features/business/model";
import { Button } from "@/components/ui/button";
import { PageHeading, Panel, Status, AgentIcon, Empty, PeriodSelect, exportCsv } from "./shared";

export function FinancialChart({
  start = "",
  onlyProfit = false,
}: {
  start?: string;
  onlyProfit?: boolean;
}) {
  const { state } = useBusiness();
  const data = Array.from(new Set(state.ledger.filter((r) => r.date >= start).map((r) => r.date)))
    .sort()
    .map((date) => {
      const rows = state.ledger.filter((r) => r.date === date);
      const revenue = rows.filter((r) => r.type === "revenue").reduce((s, r) => s + r.amount, 0);
      const expenses = rows.filter((r) => r.type === "expense").reduce((s, r) => s + r.amount, 0);
      return {
        date: new Date(`${date}T12:00:00`).toLocaleDateString("it-IT", {
          day: "numeric",
          month: "short",
        }),
        Ricavi: revenue,
        Spese: expenses,
        Utile: revenue - expenses,
      };
    });
  if (!data.length) return <Empty title="Nessun movimento nel periodo selezionato." />;
  return (
    <div className="chart-box">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 15, right: 12, left: 2, bottom: 5 }}>
          <defs>
            <linearGradient id="revenueFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.2} />
              <stop offset="100%" stopColor="var(--primary)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 5" vertical={false} />
          <XAxis dataKey="date" tickLine={false} axisLine={false} minTickGap={45} dy={10} />
          <YAxis
            tickLine={false}
            axisLine={false}
            tickFormatter={(v) => `€ ${v >= 1000 ? `${(v / 1000).toFixed(1)}k` : v}`}
            width={53}
          />
          <Tooltip formatter={(v: number) => euro(v)} />
          {!onlyProfit && (
            <Area
              type="monotone"
              dataKey="Ricavi"
              stroke="var(--primary)"
              strokeWidth={2.5}
              fill="url(#revenueFill)"
              isAnimationActive={false}
            />
          )}
          <Area
            type="monotone"
            dataKey="Spese"
            stroke="var(--violet)"
            strokeWidth={1.5}
            strokeDasharray="4 4"
            fill="transparent"
            hide={onlyProfit}
            isAnimationActive={false}
          />
          <Area
            type="monotone"
            dataKey="Utile"
            stroke="var(--success)"
            strokeWidth={1.5}
            fill="transparent"
            hide={!onlyProfit}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
export function Dashboard() {
  const { state, demo } = useBusiness();
  const [period, setPeriod] = useState("month");
  const start = period === "week" ? "2026-11-24" : period === "month" ? "2026-11-01" : "";
  const m = metrics(state, start);
  const pending = state.approvals.filter((a) => a.status === "In attesa");
  const running = state.tasks.filter((t) => t.status === "In corso").length;
  const cards = [
    {
      label: "Ricavi totali",
      value: compactEuro(m.revenue),
      icon: TrendingUp,
      tone: "blue",
      note: "Ricavi registrati nel periodo",
    },
    {
      label: "Spese totali",
      value: compactEuro(m.expenses),
      icon: TrendingDown,
      tone: "violet",
      note: "Costi registrati nel periodo",
    },
    {
      label: "Utile netto operativo",
      value: compactEuro(m.profit),
      icon: Wallet,
      tone: "green",
      note: "Ricavi meno spese · imposte escluse",
    },
    {
      label: "Ordini totali",
      value: m.orders,
      icon: ShoppingCart,
      tone: "amber",
      note: "Ordini registrati nel periodo",
    },
  ];
  return (
    <div className="page-enter">
      <PageHeading
        title="Panoramica aziendale"
        subtitle="Il tuo business, sotto controllo. Ogni decisione, in un unico posto."
        action={
          <div className="flex gap-2">
            <PeriodSelect value={period} onChange={setPeriod} />
            <Button
              variant="outline"
              size="icon"
              title="Esporta riepilogo"
              aria-label="Esporta riepilogo"
              onClick={() =>
                exportCsv(`riepilogo-${demo ? "demo" : "reale"}.csv`, [
                  ["Fonte", demo ? "DEMO" : "Registri aziendali"],
                  ["Ricavi", m.revenue],
                  ["Spese", m.expenses],
                  ["Utile operativo (imposte escluse)", m.profit],
                  ["Ordini", m.orders],
                ])
              }
            >
              <Download />
            </Button>
          </div>
        }
      />
      <div className="mt-6 grid grid-cols-2 gap-4 xl:grid-cols-4">
        {cards.map((c) => (
          <div className="panel metric-card" key={c.label}>
            <div className="metric-label">
              <span>{c.label}</span>
              <span className={`metric-icon tone-${c.tone}`}>
                <c.icon size={15} />
              </span>
            </div>
            <div className="metric-number">{c.value}</div>
            <div className="metric-foot">
              <span className={`text-${c.tone === "green" ? "success" : "muted-foreground"}`}>
                {demo ? "Dati demo" : "Dati registrati"}
              </span>
              <span>·</span>
              {c.note}
            </div>
          </div>
        ))}
      </div>
      <div className="panel mt-4 grid grid-cols-2 lg:grid-cols-4">
        {[
          {
            label: "Tasso di conversione",
            value: `${m.conversion.toFixed(2).replace(".", ",")}%`,
            icon: Target,
            note: `${state.sessions.toLocaleString("it-IT")} visite registrate`,
          },
          {
            label: "Prodotti attivi",
            value: state.products.filter((p) => p.status === "Approvato").length,
            icon: Package,
            note: `${state.products.length} prodotti nel catalogo`,
          },
          { label: "Clienti", value: m.customers, icon: Users, note: "Clienti unici nel periodo" },
          {
            label: "Attività in corso",
            value: running,
            icon: Bot,
            note: demo ? "Esecuzioni simulate" : "Gestione manuale controllata",
          },
        ].map((c) => (
          <div className="mini-stat" key={c.label}>
            <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
              <c.icon size={13} />
              {c.label}
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <strong className="font-display text-xl">{c.value}</strong>
              <span className="text-[10px] text-muted-foreground">{c.note}</span>
            </div>
          </div>
        ))}
      </div>
      <div className="dashboard-grid mt-5">
        <Panel
          title="Andamento finanziario"
          subtitle="Ricavi e spese nel periodo selezionato"
          action={
            <div className="chart-legend">
              <span>
                <i className="bg-primary" />
                Ricavi
              </span>
              <span>
                <i className="bg-violet" />
                Spese
              </span>
            </div>
          }
        >
          <FinancialChart start={start} />
          <div className="stat-row">
            <div>
              <span>Ricavi</span>
              <strong>{compactEuro(m.revenue)}</strong>
            </div>
            <div>
              <span>Spese</span>
              <strong>{compactEuro(m.expenses)}</strong>
            </div>
            <div>
              <span>Risultato operativo</span>
              <strong className="text-success">{compactEuro(m.profit)}</strong>
            </div>
          </div>
        </Panel>
        <Panel
          title="Il tuo team AI"
          subtitle={
            demo
              ? "6 agenti specializzati · Simulazione"
              : "Manager e sei agenti AI · Azioni esterne solo con approvazione"
          }
          action={
            <Button asChild variant="ghost" size="icon">
              <Link to="/agenti" title="Gestisci agenti" aria-label="Gestisci agenti">
                <ArrowUpRight size={15} />
              </Link>
            </Button>
          }
        >
          {agentDefinitions.map((a) => {
            const task = state.tasks.find((t) => t.agent === a.id && t.status === "In corso");
            return (
              <div className="agent-list-row" key={a.id}>
                <div className={`agent-symbol tone-${a.color}`}>
                  <AgentIcon id={a.id} />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-xs font-medium">{a.name}</h3>
                  <p className="mt-1 truncate text-[10px] text-muted-foreground">
                    {task?.title ?? "Nessuna attività in esecuzione"}
                  </p>
                </div>
                <Status
                  value={state.settings.stopped ? "In pausa" : task ? "In corso" : "Disponibile"}
                />
              </div>
            );
          })}
        </Panel>
      </div>
      <div className="dashboard-grid mt-5">
        <Panel
          title="In attesa di approvazione"
          subtitle="Le decisioni importanti restano nelle tue mani."
          action={<span className="status status-waiting">{pending.length} richieste</span>}
        >
          {pending.length ? (
            <div className="divide-y divide-border">
              {pending.slice(0, 3).map((a) => (
                <div key={a.id} className="flex items-center gap-3 px-[22px] py-4">
                  <div className="agent-symbol tone-amber">
                    <ShieldCheck size={17} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium">{a.title}</p>
                    <p className="mt-1 text-[10px] text-muted-foreground">
                      {agentDefinitions.find((agent) => agent.id === a.agent)?.name} ·{" "}
                      {demo ? "Proposta demo" : "Proposta manuale"}
                    </p>
                  </div>
                  <span className="text-xs font-medium">
                    {a.amount > 0 ? euro(a.amount) : "Prodotto"}
                  </span>
                  <Button asChild variant="outline" size="sm" className="ml-2 text-[10px]">
                    <Link to="/approvazioni">
                      Esamina <ArrowRight size={11} />
                    </Link>
                  </Button>
                </div>
              ))}
            </div>
          ) : (
            <Empty title="Nessuna richiesta in attesa." />
          )}
        </Panel>
        <Panel
          title="Budget operativo"
          action={<Wallet size={16} className="text-muted-foreground" />}
        >
          <div className="px-[22px] pb-[22px]">
            <p className="text-[11px] text-muted-foreground">Budget disponibile</p>
            <div className="mt-2 flex items-baseline gap-2">
              <strong className="font-display text-[27px] font-bold">
                {compactEuro(m.available)}
              </strong>
              <span className="text-xs text-muted-foreground">
                / {compactEuro(state.settings.budget)}
              </span>
            </div>
            <div className="budget-track mt-5">
              <progress
                value={Math.min(m.expenses, state.settings.budget)}
                max={state.settings.budget || 1}
              />
            </div>
            <div className="mt-2 flex justify-between text-[10px] text-muted-foreground">
              <span>{compactEuro(m.expenses)} utilizzati</span>
              <span>
                {state.settings.budget ? Math.round((m.expenses / state.settings.budget) * 100) : 0}
                % del budget
              </span>
            </div>
            <div className="mt-6 flex items-center gap-2 border-t border-border pt-4 text-[11px] text-muted-foreground">
              <ShieldCheck size={14} className="text-success" />
              <span>
                Limite per operazione:{" "}
                <strong className="text-foreground">{euro(state.settings.operationLimit)}</strong>
              </span>
            </div>
            <Button asChild variant="link" size="sm" className="mt-2 h-7 px-0 text-[11px]">
              <Link to="/finanze">
                Gestisci budget <ArrowRight size={11} />
              </Link>
            </Button>
          </div>
        </Panel>
      </div>
      <div className="dashboard-grid mt-5">
        <Panel
          title="Attività recenti"
          action={
            <Button asChild variant="link" size="sm" className="text-[11px]">
              <Link to="/automazioni">
                Tutte le attività <ArrowRight size={12} />
              </Link>
            </Button>
          }
        >
          {state.activity.length ? (
            state.activity.slice(0, 4).map((a) => (
              <div className="activity-item" key={a.id}>
                <div className="activity-icon">
                  {a.type === "approval" ? (
                    <ShieldCheck />
                  ) : a.type === "finance" ? (
                    <Wallet />
                  ) : a.type === "product" ? (
                    <Package />
                  ) : (
                    <Activity />
                  )}
                </div>
                <div className="flex-1">
                  <p className="text-xs">{a.title}</p>
                  <p className="activity-detail">{a.detail}</p>
                </div>
                <time className="text-[10px] text-muted-foreground">
                  {new Date(a.date).toLocaleTimeString("it-IT", {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </time>
              </div>
            ))
          ) : (
            <Empty title="Le attività registrate appariranno qui." />
          )}
          <div className="h-3" />
        </Panel>
        <Panel title="Dal tuo AI Manager" action={<Sparkles size={16} className="text-violet" />}>
          <div className="px-[22px] pb-5">
            <span className="status tone-violet">
              {demo ? "Raccomandazione dimostrativa" : "AI Manager · Fase 1"}
            </span>
            <h3 className="mt-4 text-sm font-medium">
              {demo ? "Un’opportunità da approfondire" : "Definisci il tuo prossimo obiettivo"}
            </h3>
            <p className="mt-2 text-xs leading-6 text-muted-foreground">
              {demo
                ? "Gli accessori da scrivania mostrano margini interessanti nello scenario demo. Valuta i fornitori prima di aggiungere nuovi prodotti."
                : "Chiedi un’analisi e un piano di ricerca. Nessuna fonte esterna o azione operativa è collegata."}
            </p>
            <Button asChild variant="outline" size="sm" className="mt-4 text-[11px]">
              <Link to="/manager">
                Apri AI Manager <ArrowRight size={12} />
              </Link>
            </Button>
          </div>
        </Panel>
      </div>
      <Panel
        title="Ordini recenti"
        className="mt-5"
        subtitle={
          demo
            ? "Ordini dimostrativi · Nessun pagamento reale"
            : "Registri interni · Nessun pagamento o spedizione collegati"
        }
        action={
          <Button asChild variant="link" size="sm" className="text-[11px]">
            <Link to="/ecommerce">
              Tutti gli ordini <ArrowRight size={12} />
            </Link>
          </Button>
        }
      >
        {state.orders.length ? (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Ordine</th>
                  <th>Prodotto</th>
                  <th>Cliente</th>
                  <th>Importo</th>
                  <th>Stato</th>
                </tr>
              </thead>
              <tbody>
                {state.orders.slice(0, 4).map((o) => (
                  <tr key={o.id}>
                    <td className="text-muted-foreground">#{o.id}</td>
                    <td>{o.product}</td>
                    <td className="text-muted-foreground">{o.customer}</td>
                    <td>{euro(o.total)}</td>
                    <td>
                      <Status value={o.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title="Nessun ordine registrato." />
        )}
      </Panel>
    </div>
  );
}
