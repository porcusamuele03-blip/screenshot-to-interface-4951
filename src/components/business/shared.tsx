import type { ReactNode } from "react";
import {
  Search,
  Package,
  Megaphone,
  ShoppingCart,
  MessageSquare,
  Wallet,
  Inbox,
  ArrowUpRight,
  CalendarDays,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { useBusiness } from "@/features/business/provider";

export function AgentIcon({ id }: { id: string }) {
  const icons: Record<string, typeof Search> = {
    market: Search,
    product: Package,
    marketing: Megaphone,
    sales: ShoppingCart,
    support: MessageSquare,
    finance: Wallet,
  };
  const Icon = icons[id] ?? Package;
  return <Icon />;
}
export function Status({ value }: { value: string }) {
  const running = [
    "In corso",
    "Completata",
    "Approvato",
    "Approvata",
    "Consegnato",
    "Spedito",
    "Disponibile",
    "AI attiva",
  ].includes(value);
  const waiting = ["In attesa", "Da approvare", "In ricerca", "In lavorazione"].includes(value);
  return (
    <span
      className={`status ${running ? "status-running" : waiting ? "status-waiting" : "status-paused"}`}
    >
      <i className="status-dot" />
      {value}
    </span>
  );
}
export function Panel({
  title,
  subtitle,
  action,
  children,
  className = "",
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`panel ${className}`}>
      <div className="panel-head">
        <div>
          <h2 className="panel-title">{title}</h2>
          {subtitle && <p className="panel-subtitle">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}
export function PageHeading({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle: string;
  action?: ReactNode;
}) {
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="page-title">{title}</h1>
          <p className="page-subtitle">{subtitle}</p>
        </div>
        {action}
      </div>
      <DemoBanner />
    </>
  );
}
export function Empty({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div className="empty-state">
      <Inbox size={30} />
      <p>{title}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
export function Modal({
  open,
  onClose,
  title,
  description,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) onClose();
      }}
    >
      <DialogContent className="max-h-[88vh] overflow-y-auto border-border bg-card sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}
export function DemoBanner() {
  const { demo, busy, activate, state } = useBusiness();
  if (state.settings.stopped)
    return (
      <div className="demo-banner border-destructive text-destructive">
        <strong>ARRESTO DI EMERGENZA</strong>
        <p>Tutte le attività e le approvazioni sono sospese.</p>
      </div>
    );
  return demo ? (
    <div className="demo-banner">
      <span className="demo-pill">
        <i className="status-dot" />
        MODALITÀ DEMO
      </span>
      <p>Stai visualizzando dati dimostrativi. Nessuna operazione reale viene eseguita.</p>
      <Button
        variant="link"
        size="sm"
        disabled={busy}
        className="text-warning text-xs"
        onClick={activate}
      >
        Attiva spazio reale <ArrowUpRight size={13} />
      </Button>
    </div>
  ) : (
    <div className="demo-banner border-border text-success">
      <span className="status-dot" />
      <strong>SPAZIO REALE</strong>
      <p>Dati privati salvati. Manager AI attivo; fonti e azioni esterne non collegate.</p>
    </div>
  );
}
export function PeriodSelect({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="flex items-center gap-2 rounded-md border border-border bg-card px-3 py-2 text-xs">
      <CalendarDays size={14} className="text-muted-foreground" />
      <select
        aria-label="Periodo"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="max-w-40 bg-transparent outline-none"
      >
        <option value="month">Novembre 2026</option>
        <option value="week">24–30 novembre 2026</option>
        <option value="all">Tutto il periodo</option>
      </select>
    </label>
  );
}
export function exportCsv(filename: string, rows: (string | number)[][]) {
  const blob = new Blob(
    [
      "\uFEFF" +
        rows
          .map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(";"))
          .join("\n"),
    ],
    { type: "text/csv;charset=utf-8" },
  );
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
