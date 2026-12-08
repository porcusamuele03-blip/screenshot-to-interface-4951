import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { useBusiness } from "@/features/business/provider";
import { euro, logChange } from "@/features/business/model";
import {
  getIntegrations,
  proposeListingPrice,
  syncChannelOrders,
  verifyIntegration,
} from "@/features/commerce/pipeline.functions";
import { Button } from "@/components/ui/button";
import { Panel } from "./shared";

type Data = Extract<Awaited<ReturnType<typeof getIntegrations>>, { ok: true }>;

/** Authorised marketplace connections of the real workspace: status, listings sent and orders read. Nothing is simulated. */
export function Integrations({ onChange }: { onChange: () => void }) {
  const { demo, user, state, change, busy } = useBusiness();
  const load = useServerFn(getIntegrations);
  const verify = useServerFn(verifyIntegration);
  const sync = useServerFn(syncChannelOrders);
  const propose = useServerFn(proposeListingPrice);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [working, setWorking] = useState("");
  const refresh = useCallback(() => {
    load()
      .then((r) => (r.ok ? (setData(r), setError("")) : setError(r.error)))
      .catch(() => setError("Integrazioni non disponibili. Riprova più tardi."));
  }, [load]);
  useEffect(() => {
    if (!demo && user) refresh();
  }, [demo, user, refresh]);
  if (demo || !user) return null;

  async function run(key: string, fn: () => Promise<void>) {
    setWorking(key);
    try {
      await fn();
    } catch {
      toast.error("Operazione non riuscita. Riprova.");
    } finally {
      setWorking("");
      refresh();
    }
  }
  const price = (id: string) => (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const v = Number(new FormData(e.currentTarget).get("price"));
    if (!(v > 0)) return void toast.error("Inserisci un prezzo positivo.");
    void run(`p${id}`, async () => {
      const r = await propose({ data: { listingId: id, price: v } });
      if (r.ok)
        (toast.success("Proposta creata: approvala tra le approvazioni vincolanti."), onChange());
      else toast.error(r.error);
    });
  };
  const connected = data?.channels.some((c) => c.connected);

  return (
    <Panel
      title="Collegamenti commerciali"
      subtitle="Shopify ed eBay si collegano con credenziali conservate solo sul server. Senza collegamento resta l'esportazione manuale: nessuna connessione, ordine o vendita viene simulata."
      className="mt-5"
      action={
        <Button
          size="sm"
          variant="outline"
          disabled={!!working || !connected || state.settings.stopped}
          onClick={() =>
            run("sync", async () => {
              const r = await sync();
              if (!r.ok) return void toast.error(r.error);
              toast.info(
                r.results
                  .map((x) => `${x.channel}: ${x.error || `${x.orders} ordini letti`}`)
                  .join(" · ") || "Nessun canale collegato.",
              );
            })
          }
        >
          Sincronizza ordini
        </Button>
      }
    >
      <div className="space-y-4 px-[22px] pb-6 text-xs">
        {error && <p className="text-destructive">{error}</p>}
        {data && (
          <>
            <ul className="space-y-3">
              {data.channels.map((c) => (
                <li key={c.channel} className="rounded-md border border-border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong>
                      {c.name}:{" "}
                      {c.connected
                        ? "collegato"
                        : c.configured
                          ? "configurato, non assegnato a te"
                          : "non collegato"}
                    </strong>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!!working || !c.connected}
                      onClick={() =>
                        run(`v${c.channel}`, async () => {
                          const r = await verify({
                            data: { channel: c.channel as "shopify" | "ebay" },
                          });
                          (r.ok ? toast.success : toast.error)(r.detail);
                        })
                      }
                    >
                      Verifica collegamento
                    </Button>
                  </div>
                  <p className="mt-1 text-muted-foreground">
                    {c.missing.length > 0
                      ? `Configurazione mancante sul server: ${c.missing.join(", ")}. `
                      : !data.authorised
                        ? "Imposta COMMERCE_OWNER_ID con il tuo identificativo per assegnarti il collegamento. "
                        : ""}
                    {c.note}
                  </p>
                  <label className="mt-2 flex items-start gap-2">
                    <input
                      type="checkbox"
                      checked={state.settings.confirmedChannels.includes(c.channel)}
                      disabled={busy}
                      onChange={(e) =>
                        void change((s) => {
                          const set = new Set(s.settings.confirmedChannels);
                          if (e.target.checked) set.add(c.channel);
                          else set.delete(c.channel);
                          s.settings.confirmedChannels = [...set];
                          return logChange(
                            s,
                            `Regole di ${c.name} ${e.target.checked ? "confermate" : "non più confermate"} dal proprietario`,
                            "settings",
                          );
                        })
                      }
                    />
                    <span>
                      Dichiaro di aver verificato personalmente le regole di {c.name} per il mio
                      modello commerciale. Senza questa conferma un canale «da verificare» non
                      riceve pubblicazioni automatiche.
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <p className="text-muted-foreground">
              Il tuo identificativo proprietario: <code className="break-all">{data.ownerId}</code>.
              Subito, Vinted, Amazon e negozio proprietario restano «non collegato» con esportazione
              manuale.
            </p>
            {data.listings.length > 0 && (
              <div>
                <h4 className="mb-2 font-semibold">Inserzioni inviate ai canali</h4>
                <ul className="space-y-2">
                  {data.listings.map((l) => (
                    <li key={l.id} className="rounded-md border border-border p-3">
                      <div className="min-w-0 break-words">
                        <strong>{l.title}</strong> · {l.channel} · {l.status}
                        {l.price !== null && ` · ${euro(Number(l.price))}`}
                        {l.external_id && (
                          <span className="text-muted-foreground"> · id {l.external_id}</span>
                        )}
                      </div>
                      {l.error && <p className="text-destructive">{l.error}</p>}
                      {l.status === "pubblicata" && (
                        <form
                          onSubmit={price(l.id)}
                          className="mt-2 flex flex-wrap items-center gap-2"
                        >
                          <input
                            name="price"
                            type="number"
                            min=".01"
                            step=".01"
                            aria-label={`Nuovo prezzo per ${l.title}`}
                            placeholder="Nuovo prezzo €"
                            className="h-8 w-32 rounded-md border border-border bg-transparent px-2"
                          />
                          <Button size="sm" variant="outline" type="submit" disabled={!!working}>
                            Proponi prezzo
                          </Button>
                        </form>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {data.orders.length > 0 && (
              <div>
                <h4 className="mb-2 font-semibold">Ordini letti dai canali</h4>
                <ul className="space-y-1">
                  {data.orders.map((o) => (
                    <li key={o.id}>
                      {o.placed_at?.slice(0, 10)} · {o.channel} · {o.reference} · {o.status}
                      {o.total !== null && ` · ${Number(o.total).toFixed(2)} ${o.currency}`}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </div>
    </Panel>
  );
}
