import { useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import {
  ShieldCheck,
  Plug,
  BrainCircuit,
  Store,
  Workflow,
  Bell,
  ArrowRight,
  LogOut,
  Database,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useBusiness } from "@/features/business/provider";
import { stateSchema, newId, logChange } from "@/features/business/model";
import { Button } from "@/components/ui/button";
import { PageHeading, Panel, Status } from "./shared";
export function Settings() {
  const { state, change, busy, demo, user, setAuthOpen, activate, switchDemo } = useBusiness();
  const [tab, setTab] = useState("Azienda");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const result = stateSchema.shape.settings.safeParse({
      ...state.settings,
      name: String(f.get("name")),
      description: String(f.get("description")),
      objective: String(f.get("objective")),
      budget: Number(f.get("budget")),
      operationLimit: Number(f.get("operationLimit")),
      notifications: f.get("notifications") === "on",
    });
    if (!result.success) {
      toast.error("Verifica i campi e inserisci limiti non negativi.");
      return;
    }
    if (
      await change((s) => {
        s.approvals.push({
          id: newId(),
          title: "Modifica impostazioni aziendali e budget",
          agent: "manager",
          amount: 0,
          status: "In attesa",
          kind: "budget",
          target: JSON.stringify(result.data),
          date: new Date().toISOString().slice(0, 10),
        });
        return logChange(s, "Modifica impostazioni in attesa di approvazione", "approval");
      })
    )
      toast.success("Modifiche inviate al centro approvazioni. Non sono ancora applicate.");
  }
  return (
    <>
      <PageHeading
        title="Impostazioni"
        subtitle="Configura l’azienda, proteggi il budget e gestisci le connessioni."
      />
      <div className="mt-6 flex flex-wrap gap-2">
        {["Azienda", "Sicurezza", "Integrazioni", "Account"].map((t) => (
          <Button key={t} variant={tab === t ? "secondary" : "ghost"} onClick={() => setTab(t)}>
            {t}
          </Button>
        ))}
      </div>
      {tab === "Azienda" && (
        <Panel
          title="Profilo aziendale"
          subtitle="Le modifiche vengono applicate solo dopo approvazione esplicita."
          className="mt-5"
        >
          <form
            onSubmit={submit}
            className="max-w-3xl space-y-5 px-[22px] pb-6"
            key={JSON.stringify(state.settings)}
          >
            <div className="form-field">
              <label htmlFor="company-name">Nome azienda</label>
              <input
                id="company-name"
                name="name"
                defaultValue={state.settings.name}
                required
                maxLength={120}
              />
            </div>
            <div className="form-field">
              <label>Descrizione azienda</label>
              <textarea
                name="description"
                defaultValue={state.settings.description}
                maxLength={2000}
              />
            </div>
            <div className="form-field">
              <label>Obiettivo aziendale</label>
              <textarea name="objective" defaultValue={state.settings.objective} maxLength={2000} />
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="form-field">
                <label>Valuta</label>
                <select disabled>
                  <option>EUR · Euro</option>
                </select>
              </div>
              <div className="form-field">
                <label>Budget operativo (€)</label>
                <input
                  name="budget"
                  type="number"
                  min="0"
                  step=".01"
                  defaultValue={state.settings.budget}
                  required
                />
              </div>
              <div className="form-field">
                <label>Massimo per operazione (€)</label>
                <input
                  name="operationLimit"
                  type="number"
                  min="0"
                  step=".01"
                  defaultValue={state.settings.operationLimit}
                  required
                />
              </div>
            </div>
            <label className="flex items-center gap-3 text-xs">
              <input
                type="checkbox"
                name="notifications"
                defaultChecked={state.settings.notifications}
              />
              <Bell size={14} className="text-muted-foreground" />
              Avvisi nel centro operativo
            </label>
            <Button type="submit" disabled={busy || state.settings.stopped}>
              <ShieldCheck />
              Invia modifiche per approvazione
            </Button>
          </form>
        </Panel>
      )}
      {tab === "Sicurezza" && (
        <Panel title="Controllo del proprietario" className="mt-5">
          <div className="space-y-5 px-[22px] pb-6">
            {[
              "Spese e pubblicità: nessuna esecuzione esterna attiva",
              "Acquisti, fornitori e rimborsi: approvazione esplicita",
              "Comunicazioni sensibili: invio disabilitato",
              "Impostazioni importanti: conferma nel centro approvazioni",
              "Dati reali: accesso isolato per proprietario autenticato",
              "Credenziali private: mai esposte nel browser",
            ].map((t) => (
              <div key={t} className="flex items-center gap-3 text-sm">
                <ShieldCheck size={16} className="text-success" />
                {t}
              </div>
            ))}
            <p className="border-t border-border pt-5 text-xs leading-6 text-warning">
              MVP per un proprietario per azienda. Non include ruoli di team, log immutabili o un
              motore autonomo. I registri sono modificabili dal proprietario. Nessuna AI dispone di
              strumenti di spesa.
            </p>
            <Button asChild variant="outline">
              <Link to="/approvazioni">
                Centro approvazioni <ArrowRight />
              </Link>
            </Button>
          </div>
        </Panel>
      )}
      {tab === "Integrazioni" && (
        <div className="mt-5 grid gap-5 md:grid-cols-2">
          {[
            {
              name: "Lovable Cloud",
              icon: Database,
              active: true,
              description:
                "Account e spazio privato persistente. La demo è separata e non salvata.",
            },
            {
              name: "Modello AI",
              icon: BrainCircuit,
              active: true,
              description:
                "AI Manager e Ricerca di mercato attivi per analisi e piani. Nessuna fonte esterna o azione operativa collegata.",
            },
            {
              name: "Shopify",
              icon: Store,
              active: false,
              description:
                "Da collegare e verificare: catalogo, ordini e inventario. Nessuna sincronizzazione attiva.",
            },
            {
              name: "n8n",
              icon: Workflow,
              active: false,
              description:
                "Da collegare: esecuzioni, webhook autenticati e approvazioni. Nessun flusso automatico attivo.",
            },
            {
              name: "Pagamenti e rimborsi",
              icon: Plug,
              active: false,
              description:
                "Provider da configurare e testare. Nessun addebito o rimborso disponibile.",
            },
            {
              name: "Pubblicità e comunicazioni",
              icon: Bell,
              active: false,
              description:
                "Account pubblicitari, email e fonti di mercato da autorizzare. Nessun invio o acquisto attivo.",
            },
          ].map((i) => (
            <div className="panel p-6" key={i.name}>
              <div className="flex items-center justify-between">
                <span className="agent-symbol tone-blue">
                  <i.icon />
                </span>
                <Status value={i.active ? "Disponibile" : "Non collegata"} />
              </div>
              <h2 className="mt-5 text-sm font-semibold">{i.name}</h2>
              <p className="mt-3 text-xs leading-6 text-muted-foreground">{i.description}</p>
            </div>
          ))}
        </div>
      )}
      {tab === "Account" && (
        <Panel title="Il tuo spazio" className="mt-5">
          <div className="space-y-5 px-[22px] pb-6">
            <p className="text-sm">{user?.email ?? "Non hai effettuato l’accesso."}</p>
            <p className="text-xs text-muted-foreground">
              {demo
                ? "Modalità demo: modifiche solo per questa sessione."
                : "Spazio reale: modifiche salvate nel tuo account."}
            </p>
            <div className="flex flex-wrap gap-3">
              {!user ? (
                <Button onClick={() => setAuthOpen(true)}>Accedi o crea account</Button>
              ) : (
                <>
                  <Button disabled={busy} onClick={activate}>
                    Apri spazio reale
                  </Button>
                  <Button variant="outline" onClick={switchDemo}>
                    Apri demo separata
                  </Button>
                  <Button
                    variant="outline"
                    onClick={async () => {
                      await supabase.auth.signOut();
                      toast.success("Disconnessione effettuata.");
                    }}
                  >
                    <LogOut />
                    Esci
                  </Button>
                </>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Lo spazio reale parte vuoto. Non contiene vendite o attività dimostrative.
            </p>
          </div>
        </Panel>
      )}
    </>
  );
}
