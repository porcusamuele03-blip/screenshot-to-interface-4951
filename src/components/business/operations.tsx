import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  Plus,
  Pause,
  Play,
  Check,
  X,
  ShieldCheck,
  Square,
  ArrowRight,
  Clock3,
  ListChecks,
  Sparkles,
  Send,
  Bot,
  LoaderCircle,
  ChevronRight,
} from "lucide-react";
import { toast } from "sonner";
import { useBusiness } from "@/features/business/provider";
import {
  askManager,
  getCompletedResearch,
  getResearchUsage,
} from "@/features/business/manager.functions";
import { missingResearch } from "@/features/business/research";
import { AGENT_REGISTRY, type AgentId } from "@/features/agents/registry";
import {
  agentDefinitions,
  newId,
  logChange,
  approvalAllowed,
  stateSchema,
  euro,
  type Task,
  type BusinessState,
} from "@/features/business/model";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { PageHeading, Panel, Status, Modal, Empty, AgentIcon } from "./shared";

export function TaskForm({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { state, change, busy } = useBusiness();
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const title = String(f.get("title") ?? "").trim();
    if (!title) return;
    if (
      await change((s) => {
        s.tasks.unshift({
          id: newId(),
          title,
          agent: String(f.get("agent")),
          date: String(f.get("date")),
          status: "In attesa",
          mode: "controlled",
        });
        return logChange(s, `Attività creata: ${title}`, "task");
      })
    ) {
      onClose();
      toast.success("Attività registrata. Esecuzione manuale, nessuna azione esterna.");
    }
  }
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Nuova attività"
      description="La data è un promemoria. Nessun flusso automatico viene eseguito senza un’integrazione."
    >
      <form onSubmit={submit} className="space-y-4">
        <div className="form-field">
          <label htmlFor="task-title">Titolo attività</label>
          <input id="task-title" name="title" required maxLength={200} />
        </div>
        <div className="form-field">
          <label>Agente assegnato</label>
          <select name="agent">
            {agentDefinitions.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label>Data prevista</label>
          <input type="date" name="date" required defaultValue="2026-12-03" />
        </div>
        <Button disabled={busy || state.settings.stopped} className="w-full" type="submit">
          <Plus />
          Crea attività controllata
        </Button>
      </form>
    </Modal>
  );
}
export function Tasks() {
  const { state, change, busy, demo } = useBusiness();
  const [add, setAdd] = useState(false);
  const [filter, setFilter] = useState("Tutte");
  async function update(id: string, status: Task["status"]) {
    if (
      await change((s) => {
        const t = s.tasks.find((t) => t.id === id);
        if (!t) return s;
        t.status = status;
        return logChange(
          s,
          `${t.title}: ${status}`,
          "task",
          "Aggiornamento manuale — nessuna esecuzione esterna",
        );
      })
    )
      toast.success("Stato aggiornato manualmente.");
  }
  return (
    <>
      <PageHeading
        title="Automazioni e attività"
        subtitle="Assegna, monitora e controlla ogni fase del lavoro."
        action={
          <Button disabled={state.settings.stopped} onClick={() => setAdd(true)}>
            <Plus />
            Nuova attività
          </Button>
        }
      />
      <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {["In attesa", "In corso", "Completata", "In pausa"].map((status) => (
          <div key={status} className="panel p-5">
            <p className="text-xs text-muted-foreground">{status}</p>
            <strong className="mt-3 block font-display text-2xl">
              {state.tasks.filter((t) => t.status === status).length}
            </strong>
          </div>
        ))}
      </div>
      <Panel
        title="Flussi controllati"
        className="mt-5"
        subtitle="Stati aggiornati dal proprietario · n8n non collegato"
        action={
          <select
            value={filter}
            aria-label="Filtra attività"
            onChange={(e) => setFilter(e.target.value)}
            className="control-input w-auto text-xs"
          >
            {["Tutte", "In attesa", "In corso", "Completata", "In pausa"].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        }
      >
        {state.tasks.filter((t) => filter === "Tutte" || t.status === filter).length ? (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Attività</th>
                  <th>Agente</th>
                  <th>Data</th>
                  <th>Stato</th>
                  <th>Controlli manuali</th>
                </tr>
              </thead>
              <tbody>
                {state.tasks
                  .filter((t) => filter === "Tutte" || t.status === filter)
                  .map((t) => (
                    <tr key={t.id}>
                      <td>{t.title}</td>
                      <td className="text-muted-foreground">
                        {agentDefinitions.find((a) => a.id === t.agent)?.name}
                      </td>
                      <td>{t.date}</td>
                      <td>
                        <Status value={t.status} />
                      </td>
                      <td>
                        <div className="flex gap-1">
                          {t.status !== "Completata" && (
                            <>
                              <Button
                                variant="ghost"
                                size="icon"
                                title={
                                  t.status === "In corso" ? "Metti in pausa" : "Segna in corso"
                                }
                                aria-label={`${t.status === "In corso" ? "Pausa" : "Avvia manualmente"} ${t.title}`}
                                disabled={
                                  busy ||
                                  state.settings.stopped ||
                                  !state.agents.find((a) => a.id === t.agent)?.enabled
                                }
                                onClick={() =>
                                  update(t.id, t.status === "In corso" ? "In pausa" : "In corso")
                                }
                              >
                                {t.status === "In corso" ? <Pause /> : <Play />}
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                title="Segna completata manualmente"
                                aria-label={`Completa ${t.title}`}
                                disabled={busy || state.settings.stopped}
                                onClick={() => update(t.id, "Completata")}
                              >
                                <Check />
                              </Button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title="Nessuna attività in questo stato." />
        )}
      </Panel>
      <Panel
        title="Registro attività"
        subtitle={
          demo
            ? "Cronologia dimostrativa e modifiche di questa sessione"
            : "Cronologia delle modifiche del proprietario"
        }
        className="mt-5"
      >
        {state.activity.length ? (
          <div className="divide-y divide-border">
            {state.activity.slice(0, 20).map((a) => (
              <div key={a.id} className="flex justify-between gap-4 px-[22px] py-4">
                <div>
                  <p className="text-xs">{a.title}</p>
                  <p className="mt-1 text-[11px] text-muted-foreground">{a.detail}</p>
                </div>
                <time className="text-[10px] text-muted-foreground">
                  {new Date(a.date).toLocaleString("it-IT")}
                </time>
              </div>
            ))}
          </div>
        ) : (
          <Empty title="Nessuna attività registrata." />
        )}
      </Panel>
      <TaskForm open={add} onClose={() => setAdd(false)} />
    </>
  );
}
export function Agents() {
  const { state, change, busy, demo } = useBusiness();
  const [detail, setDetail] = useState<string | null>(null);
  const [task, setTask] = useState(false);
  const agent = agentDefinitions.find((a) => a.id === detail);
  return (
    <>
      <PageHeading
        title="Agenti AI"
        subtitle="Un team specializzato. Una direzione comune. Il controllo resta tuo."
        action={
          <Button disabled={state.settings.stopped} onClick={() => setTask(true)}>
            <Plus />
            Assegna attività
          </Button>
        }
      />
      <div className="mt-6 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {agentDefinitions.map((a) => {
          const enabled = state.agents.find((x) => x.id === a.id)?.enabled;
          const tasks = state.tasks.filter((t) => t.agent === a.id);
          return (
            <div className="panel p-6" key={a.id}>
              <div className="flex justify-between">
                <div className={`agent-symbol tone-${a.color}`}>
                  <AgentIcon id={a.id} />
                </div>
                <Status
                  value={
                    !enabled || state.settings.stopped
                      ? "In pausa"
                      : AGENT_REGISTRY[a.id as AgentId]?.executable
                        ? demo
                          ? "Solo demo"
                          : "AI attiva"
                        : "Solo manuale"
                  }
                />
              </div>
              <h2 className="mt-5 font-display text-base font-semibold">{a.name}</h2>
              <p className="mt-2 min-h-10 text-xs leading-6 text-muted-foreground">
                {a.description}
              </p>
              <div className="mt-5 flex justify-between border-y border-border py-4 text-xs">
                <span className="text-muted-foreground">
                  Attività assegnate{" "}
                  <strong className="ml-2 text-foreground">{tasks.length}</strong>
                </span>
                <span className="text-muted-foreground">
                  Completate{" "}
                  <strong className="ml-2 text-success">
                    {tasks.filter((t) => t.status === "Completata").length}
                  </strong>
                </span>
              </div>
              <div className="mt-4 flex items-center justify-between">
                <Button
                  variant="link"
                  size="sm"
                  className="px-0 text-xs"
                  onClick={() => setDetail(a.id)}
                >
                  Configurazione <ArrowRight size={12} />
                </Button>
                <Switch
                  aria-label={`Abilita ${a.name}`}
                  checked={enabled ?? false}
                  disabled={busy || state.settings.stopped}
                  onCheckedChange={(v) =>
                    change((s) => {
                      const found = s.agents.find((x) => x.id === a.id);
                      if (found) found.enabled = v;
                      if (!v)
                        s.tasks = s.tasks.map((t) =>
                          t.agent === a.id && t.status === "In corso"
                            ? { ...t, status: "In pausa" }
                            : t,
                        );
                      return logChange(s, `${a.name}: ${v ? "abilitato" : "sospeso"}`, "security");
                    })
                  }
                />
              </div>
              <p className="mt-4 text-[10px] text-muted-foreground">
                {AGENT_REGISTRY[a.id as AgentId]?.executable
                  ? demo
                    ? "Demo · L’AI si attiva soltanto nello spazio reale"
                    : AGENT_REGISTRY[a.id as AgentId]?.usesWeb
                      ? "AI attiva · Ricerca web in sola lettura · Nessuna azione esterna"
                      : "AI attiva · Prepara e propone · Ogni azione esterna richiede approvazione"
                  : "Solo attività manuali · Azioni esterne disabilitate"}
              </p>
            </div>
          );
        })}
      </div>
      <Modal
        open={!!agent}
        onClose={() => setDetail(null)}
        title={agent?.name ?? "Agente"}
        description={
          agent && AGENT_REGISTRY[agent.id as AgentId]?.executable
            ? "Agente AI attivo, coordinato dal Manager: analizza, prepara e propone. Nessun acquisto, pagamento, pubblicazione o contatto senza la tua approvazione."
            : "Questo agente supporta soltanto attività manuali, senza esecuzione AI o strumenti esterni."
        }
      >
        {agent && (
          <>
            <h3 className="text-xs text-muted-foreground">Responsabilità</h3>
            <ul className="space-y-3 text-sm">
              {agent.responsibilities.map((r) => (
                <li key={r} className="flex items-center gap-2">
                  <Check size={14} className="text-primary" />
                  {r}
                </li>
              ))}
            </ul>
            <h3 className="mt-4 text-xs text-muted-foreground">Attività assegnate</h3>
            {state.tasks
              .filter((t) => t.agent === agent.id)
              .map((t) => (
                <div key={t.id} className="flex justify-between gap-3 text-xs">
                  <span>{t.title}</span>
                  <Status value={t.status} />
                </div>
              ))}
            <p className="mt-4 border-t border-border pt-4 text-xs leading-6 text-warning">
              Permessi attuali: pianificazione e registrazione manuale. Nessuna spesa, comunicazione
              o pubblicazione automatica.
            </p>
          </>
        )}
      </Modal>
      <TaskForm open={task} onClose={() => setTask(false)} />
    </>
  );
}
export function Approvals() {
  const { state, change, busy, demo } = useBusiness();
  const [selected, setSelected] = useState<string | null>(null);
  const [tab, setTab] = useState("In attesa");
  const a = state.approvals.find((a) => a.id === selected);
  async function decide(approved: boolean) {
    if (!a) return;
    if (approved && !approvalAllowed(a.amount, state)) {
      toast.error("Approvazione bloccata: arresto attivo o limite di budget superato.");
      return;
    }
    if (
      await change((s) => {
        const item = s.approvals.find((x) => x.id === a.id);
        if (!item || item.status !== "In attesa") return s;
        item.status = approved ? "Approvata" : "Rifiutata";
        if (approved && item.kind === "product") {
          const p = s.products.find((p) => p.id === item.target);
          if (p) p.status = "Approvato";
        }
        if (!approved && item.kind === "product") {
          const p = s.products.find((p) => p.id === item.target);
          if (p) p.status = "In ricerca";
        }
        if (approved && item.kind === "budget") {
          s.settings = stateSchema.shape.settings.parse(JSON.parse(item.target));
        }
        return logChange(
          s,
          `${approved ? "Approvata" : "Rifiutata"}: ${item.title}`,
          "approval",
          "Decisione del proprietario. Nessuna azione esterna eseguita.",
        );
      })
    ) {
      setSelected(null);
      toast.success(
        approved
          ? "Approvazione registrata. Nessuna operazione esterna eseguita."
          : "Richiesta rifiutata.",
      );
    }
  }
  return (
    <>
      <PageHeading
        title="Centro approvazioni"
        subtitle="Ogni decisione importante richiede il tuo consenso esplicito."
      />
      <div className="mt-6 flex gap-2">
        {["In attesa", "Approvata", "Rifiutata"].map((v) => (
          <Button key={v} variant={tab === v ? "secondary" : "ghost"} onClick={() => setTab(v)}>
            {v}{" "}
            <span className="text-muted-foreground">
              {state.approvals.filter((a) => a.status === v).length}
            </span>
          </Button>
        ))}
      </div>
      <Panel
        title="Richieste di approvazione"
        subtitle="L’approvazione autorizza una decisione interna, non esegue spese o azioni esterne."
        className="mt-5"
      >
        {state.approvals.filter((a) => a.status === tab).length ? (
          <div className="divide-y divide-border">
            {state.approvals
              .filter((a) => a.status === tab)
              .map((a) => (
                <div key={a.id} className="flex flex-wrap items-center gap-4 p-5">
                  <div className="agent-symbol tone-amber">
                    <ShieldCheck />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm">{a.title}</h3>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {a.kind === "budget"
                        ? "Impostazioni aziendali"
                        : agentDefinitions.find((x) => x.id === a.agent)?.name}{" "}
                      · {a.date} · {demo ? "Demo" : "Proposta interna"}
                    </p>
                  </div>
                  <span className="text-sm">{a.amount ? euro(a.amount) : "Nessuna spesa"}</span>
                  <Status value={a.status} />
                  <Button variant="outline" size="sm" onClick={() => setSelected(a.id)}>
                    Esamina <ArrowRight size={12} />
                  </Button>
                </div>
              ))}
          </div>
        ) : (
          <Empty title="Nessuna richiesta in questo stato." />
        )}
      </Panel>
      <Modal
        open={!!a}
        onClose={() => setSelected(null)}
        title={a?.title ?? "Richiesta"}
        description="Verifica la richiesta prima di confermare. Nessuna operazione esterna viene eseguita."
      >
        {a && (
          <>
            <div className="flex justify-between border-b border-border py-3 text-sm">
              <span className="text-muted-foreground">Importo proposto</span>
              <strong>{euro(a.amount)}</strong>
            </div>
            <p className="text-xs leading-6 text-muted-foreground">
              Limite per operazione: {euro(state.settings.operationLimit)}. Le approvazioni non
              generano pagamenti, ordini ai fornitori, rimborsi o campagne.
            </p>
            {a.kind === "budget" && (
              <div className="space-y-2 rounded-md bg-secondary p-4 text-xs">
                {Object.entries(JSON.parse(a.target) as BusinessState["settings"])
                  .filter(([k]) => !["stopped"].includes(k))
                  .map(([k, v]) => (
                    <p key={k}>
                      <span className="text-muted-foreground">
                        {(
                          {
                            name: "Nome",
                            description: "Descrizione",
                            objective: "Obiettivo",
                            currency: "Valuta",
                            budget: "Budget",
                            operationLimit: "Limite per operazione",
                            notifications: "Notifiche",
                          } as Record<string, string>
                        )[k] ?? k}
                        :{" "}
                      </span>
                      {typeof v === "boolean" ? (v ? "Attive" : "Disattive") : String(v)}
                    </p>
                  ))}
              </div>
            )}
            {a.status === "In attesa" && (
              <div className="flex gap-3">
                <Button
                  variant="outline"
                  disabled={busy || state.settings.stopped}
                  onClick={() => decide(false)}
                  className="flex-1"
                >
                  <X />
                  Rifiuta
                </Button>
                <Button
                  disabled={busy || !approvalAllowed(a.amount, state)}
                  onClick={() => decide(true)}
                  className="flex-1"
                >
                  <Check />
                  Approva
                </Button>
              </div>
            )}
            {a.status === "In attesa" && !approvalAllowed(a.amount, state) && (
              <p className="text-xs text-warning">
                Bloccata: arresto di emergenza o budget insufficiente.
              </p>
            )}
          </>
        )}
      </Modal>
    </>
  );
}
export function Manager() {
  const { state, change, busy, demo, user, setAuthOpen, activate } = useBusiness();
  const [text, setText] = useState("");
  const [add, setAdd] = useState(false);
  const [objective, setObjective] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [error, setError] = useState("");
  const ask = useServerFn(askManager);
  const loadUsage = useServerFn(getResearchUsage);
  const [usage, setUsage] = useState<Awaited<ReturnType<typeof getResearchUsage>> | null>(null);
  useEffect(() => {
    if (demo || !user) return;
    loadUsage()
      .then(setUsage)
      .catch(() => setUsage(null));
  }, [demo, user, loadUsage]);
  const loadCompleted = useServerFn(getCompletedResearch);
  const recovered = useRef(false);
  useEffect(() => {
    // Recover completed reports missing from the chat (e.g. after a dropped connection).
    if (demo || !user || recovered.current) return;
    recovered.current = true;
    loadCompleted()
      .then(async (rows) => {
        if (!missingResearch(rows, state.conversations).length) return;
        const saved = await change((s) => {
          const missing = missingResearch(rows, s.conversations).reverse();
          for (const r of missing)
            s.conversations.push(
              { id: newId(), role: "owner", text: r.question, date: r.date },
              { id: newId(), role: "manager", text: r.text, date: r.date, researchId: r.id },
            );
          return logChange(
            s,
            "Rapporto di ricerca recuperato",
            "task",
            "Recuperato dai dati salvati · Nessuna nuova ricerca o richiesta AI",
          );
        });
        if (!saved) recovered.current = false;
      })
      .catch(() => {
        recovered.current = false;
      });
  }, [demo, user, loadCompleted, state.conversations, change]);

  async function send(e: FormEvent) {
    e.preventDefault();
    const input = text.trim();
    if (!input || aiBusy) return;
    if (demo) {
      if (!user) {
        setError("Accedi e attiva uno spazio reale per usare l’AI. Il tuo testo resta qui.");
        setAuthOpen(true);
      } else {
        const activated = await activate();
        setError(
          activated
            ? "Spazio reale pronto. Premi di nuovo Invio per parlare con l’AI Manager."
            : "Spazio reale non attivato. Il tuo testo resta qui; verifica il messaggio mostrato.",
        );
      }
      return;
    }

    setAiBusy(true);
    setError("");
    try {
      const result = await ask({ data: { message: input } });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      const saved = await change((s) => {
        const date = new Date().toISOString();
        s.conversations.push(
          { id: newId(), role: "owner", text: input, date },
          { id: newId(), role: "manager", text: result.text, date, researchId: result.researchId },
        );
        return logChange(
          s,
          "Analisi AI completata",
          "task",
          /^(RICERCA DI MERCATO|PRODOTTI E FORNITORI)/.test(result.text)
            ? "Ricerca web reale · Solo lettura, nessuna azione esterna"
            : "AI Manager · Piano senza ricerca esterna",
        );
      });
      if (saved) setText("");
      else setError("Risposta ricevuta ma non salvata. Ricarica e verifica la cronologia.");
    } catch {
      setError(
        "Servizio AI non raggiungibile. Il tuo testo è ancora nel campo e nessuna risposta è stata salvata.",
      );
    } finally {
      setAiBusy(false);
      if (!demo)
        loadUsage()
          .then(setUsage)
          .catch(() => {});
    }
  }
  async function saveObjective(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const value = String(f.get("objective")).trim();
    if (
      await change((s) => {
        s.approvals.push({
          id: newId(),
          title: "Aggiornamento obiettivo aziendale",
          agent: "manager",
          amount: 0,
          status: "In attesa",
          kind: "budget",
          target: JSON.stringify({ ...s.settings, objective: value }),
          date: new Date().toISOString().slice(0, 10),
        });
        return logChange(s, "Nuovo obiettivo da approvare", "approval");
      })
    ) {
      setObjective(false);
      toast.success("Obiettivo inviato al centro approvazioni.");
    }
  }
  return (
    <>
      <PageHeading
        title="AI Manager"
        subtitle="Dai una direzione al business. Coordina il team. Valuta ogni decisione."
        action={
          <Button onClick={() => setObjective(true)} disabled={state.settings.stopped}>
            <Sparkles />
            Definisci obiettivo
          </Button>
        }
      />
      <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <Panel
          title="Sala di controllo"
          subtitle="AI Manager + Ricerca di mercato · Ricerca web in sola lettura"
          action={
            <span className="status tone-violet">
              {demo ? "Demo · Accesso richiesto" : "Fase 2 · Ricerca reale"}
            </span>
          }
        >
          <div className="flex min-h-96 flex-col">
            <div className="max-h-[520px] flex-1 space-y-4 overflow-y-auto p-[22px]">
              {!state.conversations.length ? (
                <div className="py-14 text-center">
                  <span className="agent-symbol tone-violet mx-auto">
                    <Bot />
                  </span>
                  <h3 className="mt-5 text-base font-semibold">
                    Qual è il tuo prossimo obiettivo?
                  </h3>
                  <p className="mx-auto mt-3 max-w-sm text-xs leading-6 text-muted-foreground">
                    L’AI Manager analizza la domanda e, quando serve, delega a Ricerca di mercato
                    una ricerca web reale con fonti citate. Non esegue operazioni commerciali.
                  </p>
                </div>
              ) : (
                state.conversations.map((c) => (
                  <div key={c.id}>
                    <p
                      className={`mb-2 text-[10px] text-muted-foreground ${c.role === "owner" ? "text-right" : ""}`}
                    >
                      {c.role === "owner"
                        ? "Tu"
                        : c.text.startsWith("RICERCA DI MERCATO")
                          ? "Ricerca di mercato · Fonti web reali"
                          : c.text.startsWith("AI MANAGER")
                            ? "AI Manager · Risposta AI"
                            : "Piano guidato · Non AI"}
                    </p>
                    <div className={`chat-bubble ${c.role === "owner" ? "owner" : ""}`}>
                      {c.text}
                    </div>
                  </div>
                ))
              )}
              {aiBusy && (
                <div
                  role="status"
                  className="flex items-center gap-3 text-xs text-muted-foreground"
                >
                  <LoaderCircle className="animate-spin text-primary" />
                  <span>
                    Il Manager sta valutando la domanda; se necessario Ricerca di mercato consulta
                    il web in sola lettura.
                  </span>
                </div>
              )}
            </div>
            <div className="border-t border-border p-4">
              {error && (
                <p role="alert" className="mb-3 text-xs leading-5 text-warning">
                  {error}
                </p>
              )}
              <form onSubmit={send} className="flex gap-3">
                <input
                  aria-label="Messaggio al Manager"
                  placeholder="Descrivi il tuo obiettivo aziendale…"
                  className="control-input"
                  value={text}
                  maxLength={2000}
                  disabled={aiBusy || busy}
                  onChange={(e) => setText(e.target.value)}
                  required
                />
                <Button
                  size="icon"
                  aria-label="Invia obiettivo"
                  title="Invia obiettivo"
                  type="submit"
                  disabled={aiBusy || busy || state.settings.stopped || !text.trim()}
                >
                  {aiBusy ? <LoaderCircle className="animate-spin" /> : <Send />}
                </Button>
              </form>
            </div>
          </div>
        </Panel>
        <div className="space-y-5">
          {usage && (
            <Panel title="Consumo ricerca" subtitle="Valori registrati sul server">
              <div className="space-y-3 px-[22px] pb-6 text-xs">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Query web oggi</span>
                  <strong>
                    {usage.dailyQueries} / {usage.dailyLimit}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Spesa ricerca web nel mese</span>
                  <strong>
                    {usage.monthlyEur.toFixed(3)} € / {usage.monthlyCapEur} €
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Chiamate AI oggi</span>
                  <strong>
                    {usage.aiToday} / {usage.aiDailyLimit}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Chiamate AI nel mese</span>
                  <strong>
                    {usage.aiRequests} / {usage.aiMonthlyLimit}
                    {usage.aiFailed > 0 && ` (${usage.aiFailed} non riuscite)`}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Token AI (ingresso / uscita)</span>
                  <strong>
                    {usage.aiInputTokens.toLocaleString("it-IT")} / {usage.aiOutputTokens.toLocaleString("it-IT")}
                  </strong>
                </div>
                <p className="text-[11px] leading-5 text-muted-foreground">
                  I costi AI di esecuzione sono addebitati in crediti Lovable e non sono un tetto in euro. Ricerca web e AI sono separati dal budget commerciale di {state.settings.commerce.budget} € (pubblicità esclusa).
                </p>
                {usage.recent.length > 0 && (
                  <ul className="space-y-1 border-t border-border pt-3">
                    {usage.recent.map((r) => (
                      <li key={r.id} className="flex justify-between gap-3">
                        <span className="min-w-0 truncate">
                          {r.agent === "product" ? "Prodotti · " : ""}
                          {r.question}
                        </span>
                        <span className="shrink-0 text-muted-foreground">
                          {r.status === "completed"
                            ? "Completata"
                            : r.status === "failed"
                              ? "Non riuscita"
                              : "In corso"}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </Panel>
          )}
          <Panel title="Obiettivo aziendale">
            <p className="px-[22px] pb-6 text-sm leading-7">
              {state.settings.objective || "Nessun obiettivo definito."}
            </p>
          </Panel>
          <Panel title="Strategia corrente" subtitle="Raccomandazione · Non eseguita">
            <ol className="space-y-5 px-[22px] pb-6 text-xs">
              {[
                "Validare domanda e concorrenza",
                "Confrontare margini e fornitori",
                "Approvare il piano operativo",
              ].map((s, i) => (
                <li key={s} className="flex items-center gap-3">
                  <span className="flex size-6 items-center justify-center rounded-full bg-secondary text-primary">
                    {i + 1}
                  </span>
                  {s}
                </li>
              ))}
            </ol>
          </Panel>
          <Panel
            title="Stato delle attività"
            action={
              <Button
                variant="ghost"
                size="icon"
                title="Crea attività"
                aria-label="Crea attività"
                onClick={() => setAdd(true)}
              >
                <Plus />
              </Button>
            }
          >
            <div className="space-y-3 px-[22px] pb-6">
              {["In corso", "Completata", "In attesa"].map((s) => (
                <div key={s} className="flex justify-between text-xs">
                  <span className="text-muted-foreground">{s}</span>
                  <strong>{state.tasks.filter((t) => t.status === s).length}</strong>
                </div>
              ))}
              <Button asChild variant="link" size="sm" className="px-0">
                <Link to="/automazioni">
                  Vedi attività <ArrowRight />
                </Link>
              </Button>
            </div>
          </Panel>
        </div>
      </div>
      <Panel
        title="Storico delle decisioni"
        subtitle="Decisioni esplicite del proprietario, non decisioni AI autonome."
        className="mt-5"
      >
        {state.approvals.filter((a) => a.status !== "In attesa").length ? (
          state.approvals
            .filter((a) => a.status !== "In attesa")
            .map((a) => (
              <div
                className="flex justify-between gap-4 border-t border-border p-5 text-xs"
                key={a.id}
              >
                <span>{a.title}</span>
                <Status value={a.status} />
              </div>
            ))
        ) : (
          <Empty title="Nessuna decisione registrata." />
        )}
      </Panel>
      <TaskForm open={add} onClose={() => setAdd(false)} />
      <Modal
        open={objective}
        onClose={() => setObjective(false)}
        title="Definisci un obiettivo"
        description="Le modifiche all’obiettivo richiedono una conferma nel centro approvazioni."
      >
        <form onSubmit={saveObjective} className="space-y-4">
          <div className="form-field">
            <label>Obiettivo aziendale</label>
            <textarea
              name="objective"
              defaultValue={state.settings.objective}
              required
              maxLength={2000}
            />
          </div>
          <Button disabled={busy} type="submit" className="w-full">
            Invia per approvazione
          </Button>
        </form>
      </Modal>
    </>
  );
}
