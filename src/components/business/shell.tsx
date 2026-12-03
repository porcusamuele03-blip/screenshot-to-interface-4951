import { useState, type ReactNode } from "react";
import { Link, useLocation } from "@tanstack/react-router";
import {
  LayoutDashboard,
  BrainCircuit,
  Bot,
  Package,
  ShoppingCart,
  Wallet,
  Workflow,
  ShieldCheck,
  ChartNoAxesCombined,
  Settings,
  Search,
  Bell,
  ChevronDown,
  Menu,
  Square,
  ArrowRight,
  X,
  CircleHelp,
  LogOut,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useBusiness } from "@/features/business/provider";
import { logChange } from "@/features/business/model";
import { Modal, DemoBanner } from "./shared";
import { AuthDialog } from "./auth-dialog";
const navigation = [
  { path: "/" as const, name: "Panoramica", icon: LayoutDashboard },
  { path: "/manager" as const, name: "AI Manager", icon: BrainCircuit },
  { path: "/agenti" as const, name: "Agenti AI", icon: Bot },
  { path: "/prodotti" as const, name: "Ricerca prodotti", icon: Package },
  { path: "/ecommerce" as const, name: "E-commerce", icon: ShoppingCart },
  { path: "/finanze" as const, name: "Finanze", icon: Wallet },
  { path: "/automazioni" as const, name: "Automazioni", icon: Workflow },
  { path: "/approvazioni" as const, name: "Approvazioni", icon: ShieldCheck },
  { path: "/report" as const, name: "Report e analisi", icon: ChartNoAxesCombined },
  { path: "/impostazioni" as const, name: "Impostazioni", icon: Settings },
];
export function Shell({ children }: { children: ReactNode }) {
  const { state, demo, busy, user, setAuthOpen, change, activate } = useBusiness();
  const { pathname } = useLocation();
  const [mobile, setMobile] = useState(false);
  const [stop, setStop] = useState(false);
  const [search, setSearch] = useState(false);
  const [query, setQuery] = useState("");
  const [notifications, setNotifications] = useState(false);
  const [info, setInfo] = useState(false);
  const pending = state.approvals.filter((a) => a.status === "In attesa").length;
  const active = navigation.find((n) => n.path === pathname)?.name ?? "Dettaglio prodotto";
  async function emergency() {
    if (
      await change((s) => {
        s.settings.stopped = !s.settings.stopped;
        if (s.settings.stopped)
          s.tasks = s.tasks.map((t) =>
            t.status === "In corso" ? { ...t, status: "In pausa" } : t,
          );
        return logChange(
          s,
          s.settings.stopped
            ? "Arresto di emergenza attivato"
            : "Arresto revocato dal proprietario",
          "security",
          "Le attività sospese richiedono una ripresa manuale",
        );
      })
    ) {
      setStop(false);
      toast.success(
        state.settings.stopped
          ? "Arresto revocato. Riprendi le attività singolarmente."
          : "Tutte le attività sono state sospese.",
      );
    }
  }
  return (
    <>
      <div className="app-body">
        {mobile && (
          <div
            className="fixed inset-0 z-30 bg-background/80 md:hidden"
            onClick={() => setMobile(false)}
          />
        )}
        <aside className={`app-sidebar ${mobile ? "mobile-open" : ""}`}>
          <Link to="/" className="brand" onClick={() => setMobile(false)}>
            <svg className="brand-mark" viewBox="0 0 34 38" fill="none" aria-hidden="true">
              <path
                d="M14 2h7l-7 15H7L14 2ZM22 2h7L15 32H8L22 2ZM20 22h7l6 12h-8l-5-12ZM6 22h7L7 34H0l6-12Z"
                fill="currentColor"
              />
            </svg>
            <span>
              AI Entrepreneur
              <span className="mt-1 block font-sans text-[9px] font-normal tracking-[1.4px] text-muted-foreground">
                BUSINESS OPERATING SYSTEM
              </span>
            </span>
          </Link>
          <div className="px-4">
            <Button
              variant="outline"
              className="h-10 w-full justify-between text-xs"
              onClick={() => {
                if (!user) setAuthOpen(true);
                else activate();
              }}
              disabled={busy}
            >
              <span className="flex items-center gap-2">
                <span className="workspace-avatar text-[10px]">AE</span>
                <span className="max-w-28 truncate">
                  {demo ? "Workspace demo" : state.settings.name}
                </span>
              </span>
              <ChevronDown size={13} />
            </Button>
          </div>
          <nav className="mt-3 overflow-y-auto">
            <div className="nav-section-label">CENTRO OPERATIVO</div>
            {navigation.slice(0, 3).map((n) => (
              <Link
                key={n.path}
                to={n.path}
                activeOptions={{ exact: true }}
                className="nav-link"
                onClick={() => setMobile(false)}
              >
                <n.icon />
                {n.name}
                {n.path === "/agenti" && (
                  <span className="ml-auto text-[10px] text-muted-foreground">6</span>
                )}
              </Link>
            ))}
            <div className="nav-section-label">GESTIONE BUSINESS</div>
            {navigation.slice(3, 9).map((n) => (
              <Link
                key={n.path}
                to={n.path}
                activeOptions={{ exact: true }}
                className="nav-link"
                onClick={() => setMobile(false)}
              >
                <n.icon />
                {n.name}
                {n.path === "/approvazioni" && pending > 0 && (
                  <span className="nav-count">{pending}</span>
                )}
              </Link>
            ))}
            <div className="nav-section-label">CONFIGURAZIONE</div>
            <Link to="/impostazioni" className="nav-link" onClick={() => setMobile(false)}>
              <Settings />
              Impostazioni
            </Link>
          </nav>
          <div className="sidebar-bottom">
            <div className="flex items-center gap-2 px-2 text-[10px] text-muted-foreground">
              <span
                className={state.settings.stopped ? "status-dot text-destructive" : "system-dot"}
              />
              {state.settings.stopped
                ? "Operazioni sospese"
                : demo
                  ? "Ambiente dimostrativo"
                  : "Spazio privato connesso"}
            </div>
            <Button
              variant="outline"
              className="mt-4 h-9 w-full border-destructive/25 text-[11px] text-destructive hover:text-destructive"
              onClick={() => setStop(true)}
            >
              <Square size={12} />
              {state.settings.stopped ? "Revoca arresto" : "Arresto di emergenza"}
            </Button>
            <div className="mt-5 flex items-center gap-3 px-1">
              <span className="profile-avatar">
                {user?.email?.slice(0, 2).toUpperCase() ?? "AE"}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[11px] font-medium">
                  {user?.email ?? "Il tuo workspace"}
                </p>
                <p className="mt-1 text-[9px] text-muted-foreground">
                  {demo ? "Modalità demo" : "Proprietario"}
                </p>
              </div>
              <Button asChild variant="ghost" size="icon">
                <Link
                  to="/impostazioni"
                  title="Impostazioni account"
                  aria-label="Impostazioni account"
                >
                  <ChevronDown size={12} />
                </Link>
              </Button>
            </div>
          </div>
        </aside>
        <header className="topbar">
          <div className="flex items-center gap-3">
            <Button
              variant="ghost"
              size="icon"
              className="md:hidden"
              aria-label="Apri menu"
              onClick={() => setMobile(true)}
            >
              <Menu />
            </Button>
            <div className="workspace-trigger">
              <span className="hidden text-muted-foreground sm:inline">Workspace</span>
              <span className="hidden text-muted-foreground sm:inline">/</span>
              <span>{active}</span>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="demo-pill hidden sm:inline-flex">{demo ? "DEMO" : "PRIVATO"}</span>
            <Button
              variant="ghost"
              size="icon"
              title="Cerca nel workspace"
              aria-label="Cerca nel workspace"
              onClick={() => setSearch(true)}
            >
              <Search className="text-muted-foreground" />
            </Button>
            <span className="hidden h-5 w-px bg-border sm:block" />
            <Button
              variant="ghost"
              size="icon"
              className="relative"
              title="Notifiche"
              aria-label="Notifiche"
              onClick={() => setNotifications(true)}
            >
              <Bell className="text-muted-foreground" />
              {pending > 0 && state.settings.notifications && (
                <span className="absolute right-2 top-2 size-1.5 rounded-full bg-primary" />
              )}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              title={user ? "Account" : "Accedi"}
              aria-label={user ? "Account" : "Accedi"}
              onClick={() => {
                if (!user) setAuthOpen(true);
                else setInfo(true);
              }}
            >
              <span className="profile-avatar">
                {user?.email?.slice(0, 2).toUpperCase() ?? "AE"}
              </span>
            </Button>
          </div>
        </header>
        <main className="main-content">
          {children}
          <footer className="footer-note">
            <span className="flex items-center gap-2">
              <ShieldCheck size={12} />
              Il controllo è sempre nelle tue mani.
            </span>
            <span>
              AI Entrepreneur <span className="mx-2">·</span> MVP 1.0
            </span>
          </footer>
        </main>
      </div>
      <AuthDialog />
      <Modal
        open={stop}
        onClose={() => setStop(false)}
        title={state.settings.stopped ? "Revocare l’arresto?" : "Arresto di emergenza"}
        description={
          state.settings.stopped
            ? "Le attività sospese non ripartiranno automaticamente."
            : "Tutte le attività in corso saranno sospese e le approvazioni bloccate."
        }
      >
        <p className="text-xs leading-6 text-muted-foreground">
          {demo
            ? "Operazione sulla demo, senza effetti su servizi esterni."
            : "Il blocco riguarda questo spazio. Nessun servizio esterno è collegato."}
        </p>
        <div className="flex gap-3">
          <Button variant="outline" className="flex-1" onClick={() => setStop(false)}>
            Annulla
          </Button>
          <Button
            variant={state.settings.stopped ? "default" : "destructive"}
            className="flex-1"
            disabled={busy}
            onClick={emergency}
          >
            <Square />
            {state.settings.stopped ? "Revoca arresto" : "Conferma arresto"}
          </Button>
        </div>
      </Modal>
      <Modal
        open={search}
        onClose={() => setSearch(false)}
        title="Cerca nel workspace"
        description="Pagine, prodotti e attività del tuo spazio."
      >
        <input
          aria-label="Ricerca globale"
          className="control-input"
          placeholder="Cerca…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoFocus
        />
        <div className="max-h-80 space-y-2 overflow-y-auto">
          {navigation
            .filter((n) => n.name.toLowerCase().includes(query.toLowerCase()))
            .map((n) => (
              <Link
                key={n.path}
                to={n.path}
                onClick={() => setSearch(false)}
                className="flex items-center gap-3 rounded-md px-3 py-2 text-sm hover:bg-secondary"
              >
                <n.icon size={15} className="text-muted-foreground" />
                {n.name}
                <ArrowRight className="ml-auto" size={13} />
              </Link>
            ))}
          {query &&
            state.products
              .filter((p) => p.name.toLowerCase().includes(query.toLowerCase()))
              .map((p) => (
                <Link
                  to="/prodotti/$id"
                  params={{ id: p.id }}
                  key={p.id}
                  onClick={() => setSearch(false)}
                  className="flex gap-3 px-3 py-2 text-xs"
                >
                  <Package size={15} />
                  {p.name}
                </Link>
              ))}
          {query &&
            state.tasks
              .filter((t) => t.title.toLowerCase().includes(query.toLowerCase()))
              .map((t) => (
                <Link
                  to="/automazioni"
                  key={t.id}
                  onClick={() => setSearch(false)}
                  className="flex gap-3 px-3 py-2 text-xs"
                >
                  <Workflow size={15} />
                  {t.title}
                </Link>
              ))}
        </div>
      </Modal>
      <Modal
        open={notifications}
        onClose={() => setNotifications(false)}
        title="Notifiche operative"
        description="Avvisi basati sui registri di questo spazio."
      >
        <p className="text-sm">
          {pending
            ? `${pending} richieste attendono la tua approvazione.`
            : "Nessuna richiesta in attesa."}
        </p>
        <p className="text-xs text-warning">
          Manager AI attivo. Fonti di ricerca e integrazioni esterne non collegate.
        </p>
        <Button asChild variant="outline">
          <Link to="/approvazioni" onClick={() => setNotifications(false)}>
            Esamina richieste <ArrowRight />
          </Link>
        </Button>
      </Modal>
      <Modal
        open={info}
        onClose={() => setInfo(false)}
        title="Il tuo account"
        description="Spazio privato del proprietario."
      >
        <p className="text-sm">{user?.email}</p>
        <Button asChild variant="outline">
          <Link to="/impostazioni" onClick={() => setInfo(false)}>
            Impostazioni account
          </Link>
        </Button>
      </Modal>
    </>
  );
}
