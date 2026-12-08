import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Download, LoaderCircle, Play } from "lucide-react";
import { toast } from "sonner";
import { useBusiness } from "@/features/business/provider";
import { euro, logChange } from "@/features/business/model";
import {
  addAgentTask,
  decideOperationApproval,
  getPipeline,
  planAutonomousResearch,
  runNextAgentTask,
} from "@/features/commerce/pipeline.functions";
import {
  ADAPTERS,
  connectionLabel,
  exportListing,
  type ListingDraft,
} from "@/features/channels/adapters";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Panel, Empty } from "./shared";
import { Integrations } from "./integrations";

type Data = Extract<Awaited<ReturnType<typeof getPipeline>>, { ok: true }>;

function download(d: ListingDraft, format: "csv" | "testo") {
  const f = exportListing(d, format);
  const url = URL.createObjectURL(new Blob([f.content], { type: f.mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = f.filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** Readable view of a saved, structured result. */
function Value({ v }: { v: unknown }) {
  if (v === null || v === undefined || v === "")
    return <span className="text-muted-foreground">—</span>;
  if (typeof v !== "object")
    return <span>{typeof v === "number" ? Math.round(v * 100) / 100 : String(v)}</span>;
  if (Array.isArray(v))
    return v.length ? (
      <ul className="list-disc pl-4">
        {v.map((x, i) => (
          <li key={i}>
            <Value v={x} />
          </li>
        ))}
      </ul>
    ) : (
      <span className="text-muted-foreground">nessuno</span>
    );
  return (
    <dl className="space-y-0.5">
      {Object.entries(v).map(([k, x]) => (
        <div key={k} className="grid grid-cols-[110px_minmax(0,1fr)] gap-2">
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="min-w-0 break-words">
            <Value v={x} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Commercial process, task queue, binding approvals and budget position of the real workspace. */
export function CommercePipeline() {
  const { demo, user, state, change, busy } = useBusiness();
  const load = useServerFn(getPipeline);
  const runNext = useServerFn(runNextAgentTask);
  const decide = useServerFn(decideOperationApproval);
  const add = useServerFn(addAgentTask);
  const plan = useServerFn(planAutonomousResearch);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [working, setWorking] = useState("");
  const [message, setMessage] = useState("");
  const [order, setOrder] = useState("");
  const refresh = useCallback(() => {
    load()
      .then((r) => (r.ok ? (setData(r), setError("")) : setError(r.error)))
      .catch(() => setError("Processo commerciale non disponibile. Riprova più tardi."));
  }, [load]);
  useEffect(() => {
    if (!demo && user) refresh();
  }, [demo, user, refresh]);
  if (demo || !user) return null;

  async function act(
    key: string,
    fn: () => Promise<
      | { ok: true; ran?: boolean; title?: string; status?: string; error?: string; code?: string }
      | { ok: false; error: string }
    >,
    done: string,
  ) {
    setWorking(key);
    try {
      const r = await fn();
      if (!r.ok) toast.error(r.error);
      else if (r.ran === false)
        toast.info(
          r.code === "busy"
            ? "Un'attività è già in corso."
            : "Nessuna attività eseguibile in coda.",
        );
      else if (r.error) toast.error(`${r.title}: ${r.error}`);
      else toast.success(r.title ? `${r.title}: ${r.status}` : done);
      refresh();
    } catch {
      toast.error("Operazione non riuscita. Riprova.");
    } finally {
      setWorking("");
    }
  }
  const p = data?.position;
  const stopped = state.settings.stopped;

  return (
    <>
      <Panel
        title="Processo commerciale"
        subtitle="Gli agenti analizzano, preparano e propongono. Acquisti, pubblicazioni, prezzi pubblici, campagne, comunicazioni e rimborsi richiedono la tua approvazione."
        className="mt-5"
        action={
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={!!working || stopped}
              onClick={() =>
                act(
                  "fin",
                  () => add({ data: { kind: "analisi_finanziaria" } }),
                  "Analisi finanziaria aggiunta alla coda.",
                )
              }
            >
              Analisi finanziaria
            </Button>
            <Button
              size="sm"
              disabled={!!working || stopped}
              onClick={() => act("run", () => runNext(), "")}
            >
              {working === "run" ? <LoaderCircle className="animate-spin" /> : <Play />} Esegui
              prossima attività
            </Button>
          </div>
        }
      >
        <div className="space-y-5 px-[22px] pb-6 text-xs">
          {error && <p className="text-destructive">{error}</p>}
          {p && (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
              {[
                ["Budget dichiarato", euro(p.declaredBudget), "tetto fissato da te, non denaro"],
                [
                  "Liquidità registrata",
                  p.liquidityRecorded ? euro(p.liquidity) : "non registrata",
                  "conferimenti e ricavi, meno costi e prelievi",
                ],
                [
                  "Capitale conferito",
                  euro(p.capital - p.withdrawals),
                  `conferimenti ${euro(p.capital)}, prelievi ${euro(p.withdrawals)}: non sono ricavi`,
                ],
                [
                  "Profitto effettivo",
                  euro(p.profit),
                  `ricavi ${euro(p.revenue)} meno costi ${euro(p.costs)}`,
                ],
                [
                  "Somme impegnate",
                  euro(p.committed),
                  `campagne approvate: ${euro(p.committedAds)}`,
                ],
                [
                  "Disponibilità reale",
                  euro(p.available),
                  "liquidità entro il budget, meno gli impegni",
                ],
                [
                  "Costi AI del mese",
                  `${p.aiCallsMonth} chiamate`,
                  "addebitate in crediti, non in euro",
                ],
                ["Ricerca web del mese", euro(p.exaEurMonth), "costo Exa"],
              ].map(([k, v, n]) => (
                <div key={k} className="rounded-md border border-border p-3">
                  <div className="text-muted-foreground">{k}</div>
                  <div className="text-sm font-semibold">{v}</div>
                  <div className="text-[10px] text-muted-foreground">{n}</div>
                </div>
              ))}
            </div>
          )}
          <label className="flex items-start gap-3 rounded-md border border-border p-3">
            <Switch
              checked={state.settings.autonomy}
              disabled={busy}
              onCheckedChange={(v) =>
                void change((s) => {
                  s.settings.autonomy = v;
                  return logChange(
                    s,
                    `Autonomia periodica ${v ? "attivata" : "disattivata"}`,
                    "settings",
                  );
                })
              }
              aria-label="Autonomia periodica"
            />
            <span>
              <strong>
                Autonomia periodica {state.settings.autonomy ? "attiva" : "disattivata"}
              </strong>
              <br />
              <span className="text-muted-foreground">
                Se attiva, ogni ora il sistema esegue al massimo un'attività in coda e apre il
                processo per le opportunità che hai selezionato, entro le quote AI esistenti.
                Funziona sul sito pubblicato. Non compie mai azioni esterne.
              </span>
            </span>
          </label>
          <div className="flex flex-wrap items-center gap-3 rounded-md border border-border p-3">
            <label htmlFor="research-every">
              <strong>Ricerca autonoma del Manager</strong>
            </label>
            <select
              id="research-every"
              className="h-8 rounded-md border border-border bg-background px-2"
              value={state.settings.researchEveryDays}
              disabled={busy}
              onChange={(e) =>
                void change((s) => {
                  s.settings.researchEveryDays = Number(e.target.value);
                  return logChange(
                    s,
                    `Frequenza della ricerca autonoma: ${e.target.value} giorni`,
                    "settings",
                  );
                })
              }
            >
              <option value={0}>Mai</option>
              <option value={1}>Ogni giorno</option>
              <option value={3}>Ogni 3 giorni</option>
              <option value={7}>Ogni 7 giorni</option>
              <option value={14}>Ogni 14 giorni</option>
              <option value={30}>Ogni 30 giorni</option>
            </select>
            <Button
              size="sm"
              variant="outline"
              disabled={!!working || stopped}
              onClick={() =>
                act(
                  "plan",
                  async () => {
                    const r = await plan();
                    return r.ok && !r.queued ? { ok: false as const, error: r.reason } : r;
                  },
                  "Ricerca autonoma aggiunta alla coda.",
                )
              }
            >
              Pianifica ricerca ora
            </Button>
            <span className="basis-full text-muted-foreground">
              Con l'autonomia attiva il Manager pianifica da solo nuove ricerche, fornitori
              alternativi e rivalutazioni dei dati scaduti, una alla volta e mai più spesso della
              frequenza scelta, entro i limiti AI ed Exa esistenti. Non seleziona prodotti: la
              scelta commerciale resta tua.
            </span>
          </div>

          {!data ? (
            <p className="text-muted-foreground">
              <LoaderCircle className="mr-2 inline animate-spin" size={14} />
              Caricamento…
            </p>
          ) : (
            <>
              {!data.workflows.length && (
                <Empty title="Nessun processo avviato. Apri un'opportunità reale nella pagina Prodotti e avvia il processo commerciale." />
              )}
              {data.workflows.map((w) => (
                <article key={w.id} className="rounded-md border border-border p-4">
                  <h3 className="text-sm font-semibold">{w.title}</h3>
                  <p className="mb-3 text-muted-foreground">Stato: {w.status}</p>
                  <ol className="space-y-2">
                    {data.tasks
                      .filter((t) => t.workflow_id === w.id)
                      .map((t) => (
                        <li key={t.id} className="rounded border border-border/60 p-2">
                          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                            <span className="min-w-0 truncate">
                              {t.title.split(" · ")[0]}{" "}
                              <span className="text-muted-foreground">· {t.agent}</span>
                            </span>
                            <span
                              className={
                                t.status === "completata"
                                  ? "text-emerald-400"
                                  : t.status === "non riuscita" || t.status === "annullata"
                                    ? "text-destructive"
                                    : "text-amber-400"
                              }
                            >
                              {t.status}
                              {t.attempts > 0 && t.status !== "completata"
                                ? ` · tentativo ${t.attempts}/${t.max_attempts}`
                                : ""}
                            </span>
                          </div>
                          {t.error && <p className="mt-1 text-destructive">{t.error}</p>}
                          {t.result && (
                            <details className="mt-1">
                              <summary className="cursor-pointer text-primary">
                                Risultato
                                {Array.isArray(t.sources) && t.sources.length
                                  ? ` · ${t.sources.length} fonti`
                                  : ""}
                              </summary>
                              <div className="mt-2 space-y-2">
                                <Value
                                  v={
                                    t.step === "inserzione"
                                      ? { prezzo: (t.result as Record<string, unknown>)["prezzo"] }
                                      : t.result
                                  }
                                />
                                {t.step === "inserzione" &&
                                  (
                                    (
                                      t.result as {
                                        inserzioni?: (ListingDraft & { avviso: string })[];
                                      }
                                    ).inserzioni ?? []
                                  ).map((l) => (
                                    <div
                                      key={l.channel}
                                      className="rounded border border-border/60 p-2"
                                    >
                                      <div className="font-semibold">
                                        {ADAPTERS[l.channel]?.name ?? l.channel} ·{" "}
                                        {ADAPTERS[l.channel]
                                          ? connectionLabel(ADAPTERS[l.channel]!)
                                          : "non collegato"}
                                      </div>
                                      <div>{l.title}</div>
                                      <p className="whitespace-pre-wrap text-muted-foreground">
                                        {l.description}
                                      </p>
                                      {l.avviso && <p className="text-amber-400">{l.avviso}</p>}
                                      <div className="mt-2 flex gap-2">
                                        <Button
                                          size="sm"
                                          variant="outline"
                                          onClick={() => download(l, "csv")}
                                        >
                                          <Download /> CSV
                                        </Button>
                                        <Button
                                          size="sm"
                                          variant="outline"
                                          onClick={() => download(l, "testo")}
                                        >
                                          <Download /> Testo
                                        </Button>
                                      </div>
                                    </div>
                                  ))}
                                {Array.isArray(t.sources) &&
                                  t.sources.map((s) => (
                                    <a
                                      key={String(s)}
                                      href={String(s)}
                                      target="_blank"
                                      rel="noreferrer noopener"
                                      className="block truncate text-primary"
                                    >
                                      {String(s)}
                                    </a>
                                  ))}
                              </div>
                            </details>
                          )}
                        </li>
                      ))}
                  </ol>
                </article>
              ))}

              {data.tasks.some((t) => !t.workflow_id) && (
                <div>
                  <h3 className="mb-2 text-sm font-semibold">Altre attività degli agenti</h3>
                  <ul className="space-y-2">
                    {data.tasks
                      .filter((t) => !t.workflow_id)
                      .map((t) => (
                        <li key={t.id} className="rounded border border-border/60 p-2">
                          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                            <span className="min-w-0 truncate">
                              {t.title} · {t.agent}
                            </span>
                            <span>{t.status}</span>
                          </div>
                          {t.error && <p className="mt-1 text-destructive">{t.error}</p>}
                          {t.result && (
                            <details className="mt-1">
                              <summary className="cursor-pointer text-primary">Risultato</summary>
                              <div className="mt-2">
                                <Value v={t.result} />
                              </div>
                            </details>
                          )}
                        </li>
                      ))}
                  </ul>
                </div>
              )}

              <div>
                <h3 className="mb-2 text-sm font-semibold">Approvazioni vincolanti</h3>
                {!data.approvals.length ? (
                  <p className="text-muted-foreground">Nessuna operazione da approvare.</p>
                ) : (
                  <ul className="space-y-2">
                    {data.approvals.map((a) => (
                      <li
                        key={a.id}
                        className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded border border-border/60 p-2"
                      >
                        <div className="min-w-0">
                          <div className="truncate">{a.title}</div>
                          <div className="text-muted-foreground">
                            {a.kind}
                            {a.amount !== null ? ` · ${euro(a.amount)}` : ""} · {a.status}
                          </div>
                        </div>
                        {a.status === "in attesa" && (
                          <div className="flex gap-2">
                            <Button
                              size="sm"
                              disabled={!!working || stopped}
                              onClick={() =>
                                act(
                                  a.id,
                                  () => decide({ data: { id: a.id, approved: true } }),
                                  "Approvata. Vale solo per questa operazione, una sola volta.",
                                )
                              }
                            >
                              Approva
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={!!working}
                              onClick={() =>
                                act(
                                  a.id,
                                  () => decide({ data: { id: a.id, approved: false } }),
                                  "Rifiutata.",
                                )
                              }
                            >
                              Rifiuta
                            </Button>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <form
                className="space-y-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void act(
                    "sup",
                    () => add({ data: { kind: "assistenza", message, order } }),
                    "Richiesta aggiunta alla coda dell'Assistenza clienti.",
                  ).then(() => setMessage(""));
                }}
              >
                <h3 className="text-sm font-semibold">Assistenza clienti</h3>
                <Textarea
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Incolla il messaggio del cliente: l'agente prepara una risposta e una proposta di gestione. Nulla viene inviato."
                  aria-label="Messaggio del cliente"
                />
                <div className="flex flex-wrap gap-2">
                  <Input
                    value={order}
                    onChange={(e) => setOrder(e.target.value)}
                    placeholder="Numero ordine (facoltativo)"
                    aria-label="Numero ordine"
                    className="max-w-56"
                  />
                  <Button
                    type="submit"
                    size="sm"
                    disabled={!!working || stopped || message.trim().length < 5}
                  >
                    Prepara risposta
                  </Button>
                </div>
              </form>

              <div>
                <h3 className="mb-2 text-sm font-semibold">Registro delle operazioni</h3>
                {!data.log.length ? (
                  <p className="text-muted-foreground">Nessuna operazione registrata.</p>
                ) : (
                  <ul className="space-y-1 text-muted-foreground">
                    {data.log.map((l) => (
                      <li key={l.id}>
                        {new Date(l.created_at).toLocaleString("it-IT")} · {l.kind} · {l.detail}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          )}
        </div>
      </Panel>
      <Integrations onChange={refresh} />
    </>
  );
}
