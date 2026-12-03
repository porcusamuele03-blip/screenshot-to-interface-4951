import { useState, type FormEvent } from "react";
import {
  Plus,
  ShoppingBag,
  ArrowRight,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { toast } from "sonner";
import { useBusiness } from "@/features/business/provider";
import { euro, newId, logChange, type BusinessState } from "@/features/business/model";
import { Button } from "@/components/ui/button";
import { Panel, PageHeading, Modal, Empty, Status } from "./shared";
export function Ecommerce() {
  const { state, change, busy, demo } = useBusiness();
  const [tab, setTab] = useState("Ordini");
  const [add, setAdd] = useState(false);
  const [detail, setDetail] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const order = state.orders.find((o) => o.id === detail);
  const filtered = tab === "Resi" ? state.orders.filter((o) => o.status === "Reso") : state.orders;
  const customers = Array.from(new Set(state.orders.map((o) => o.customer)));
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const total = Number(f.get("total"));
    if (!Number.isFinite(total) || total < 0) return;
    if (
      await change((s) => {
        s.orders.unshift({
          id: newId().slice(0, 8),
          product: String(f.get("product")),
          customer: String(f.get("customer")),
          date: String(f.get("date")),
          total,
          status: "In lavorazione",
          shipping: String(f.get("shipping")),
        });
        return logChange(
          s,
          "Ordine registrato manualmente",
          "product",
          "Nessun incasso o spedizione eseguiti",
        );
      })
    ) {
      setAdd(false);
      toast.success("Ordine registrato. Non è stato effettuato alcun pagamento.");
    }
  }
  async function updateOrder(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (
      await change((s) => {
        const o = s.orders.find((o) => o.id === detail);
        if (o) {
          o.status = String(f.get("status")) as BusinessState["orders"][number]["status"];
          o.shipping = String(f.get("shipping"));
        }
        return logChange(s, "Stato ordine aggiornato manualmente", "product");
      })
    ) {
      setDetail(null);
      toast.success("Registro ordine aggiornato.");
    }
  }
  async function refund() {
    if (!order) return;
    if (
      state.approvals.some(
        (a) => a.target === order.id && a.kind === "external" && a.status === "In attesa",
      )
    ) {
      toast.error("Esiste già una richiesta per questo ordine.");
      return;
    }
    if (
      await change((s) => {
        s.approvals.push({
          id: newId(),
          title: `Richiesta rimborso ordine #${order.id}`,
          agent: "support",
          amount: order.total,
          status: "In attesa",
          kind: "external",
          target: order.id,
          date: new Date().toISOString().slice(0, 10),
        });
        return logChange(s, "Richiesta rimborso da approvare", "approval");
      })
    ) {
      setDetail(null);
      toast.success("Richiesta registrata. Nessun rimborso eseguito.");
    }
  }
  return (
    <>
      <PageHeading
        title="E-commerce"
        subtitle="Catalogo, ordini e clienti. Le basi del tuo negozio digitale."
        action={
          <Button onClick={() => setAdd(true)}>
            <Plus />
            Registra ordine
          </Button>
        }
      />
      <div className="mt-6 flex flex-wrap gap-2">
        {["Ordini", "Catalogo", "Clienti", "Resi"].map((t) => (
          <Button
            key={t}
            variant={tab === t ? "secondary" : "ghost"}
            onClick={() => {
              setTab(t);
              setPage(0);
            }}
          >
            {t}
          </Button>
        ))}
      </div>
      <Panel
        title={tab}
        subtitle="Registri interni · Shopify, pagamenti e spedizioni non collegati"
        className="mt-5"
      >
        {tab === "Catalogo" ? (
          state.products.length ? (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Prodotto</th>
                    <th>Prezzo</th>
                    <th>Inventario registrato</th>
                    <th>Stato interno</th>
                  </tr>
                </thead>
                <tbody>
                  {state.products.map((p) => (
                    <tr key={p.id}>
                      <td>{p.name}</td>
                      <td>{euro(p.price)}</td>
                      <td>
                        <input
                          className="control-input max-w-24"
                          type="number"
                          min={0}
                          step={1}
                          aria-label={`Inventario ${p.name}`}
                          defaultValue={p.stock}
                          disabled={busy}
                          onBlur={(e) => {
                            const value = Number(e.target.value);
                            if (Number.isInteger(value) && value >= 0 && value !== p.stock)
                              change((s) => {
                                const item = s.products.find((x) => x.id === p.id);
                                if (item) item.stock = value;
                                return logChange(
                                  s,
                                  `Inventario aggiornato: ${p.name}`,
                                  "product",
                                  "Registrazione manuale — nessun acquisto",
                                );
                              });
                          }}
                        />
                      </td>
                      <td>
                        <Status value={p.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty title="Nessun prodotto nel catalogo." />
          )
        ) : tab === "Clienti" ? (
          customers.length ? (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Cliente</th>
                    <th>Ordini registrati</th>
                    <th>Valore ordini</th>
                  </tr>
                </thead>
                <tbody>
                  {customers.slice(page * 15, page * 15 + 15).map((c) => (
                    <tr key={c}>
                      <td>{c}</td>
                      <td>{state.orders.filter((o) => o.customer === c).length}</td>
                      <td>
                        {euro(
                          state.orders
                            .filter((o) => o.customer === c)
                            .reduce((s, o) => s + o.total, 0),
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty title="Nessun cliente registrato." />
          )
        ) : filtered.length ? (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Ordine</th>
                  <th>Prodotto</th>
                  <th>Cliente</th>
                  <th>Importo</th>
                  <th>Stato</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {filtered.slice(page * 15, page * 15 + 15).map((o) => (
                  <tr key={o.id}>
                    <td>#{o.id}</td>
                    <td>{o.product}</td>
                    <td className="text-muted-foreground">{o.customer}</td>
                    <td>{euro(o.total)}</td>
                    <td>
                      <Status value={o.status} />
                    </td>
                    <td>
                      <Button
                        variant="ghost"
                        size="icon"
                        title="Dettaglio ordine"
                        aria-label={`Dettaglio ordine ${o.id}`}
                        onClick={() => setDetail(o.id)}
                      >
                        <ArrowRight />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title={tab === "Resi" ? "Nessun reso registrato." : "Nessun ordine registrato."} />
        )}
        {tab !== "Catalogo" && (
          <div className="flex items-center justify-end gap-3 border-t border-border px-5 py-3 text-xs text-muted-foreground">
            <span>
              Pagina {page + 1} di{" "}
              {Math.max(
                1,
                Math.ceil((tab === "Clienti" ? customers.length : filtered.length) / 15),
              )}
            </span>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Pagina precedente"
              disabled={page === 0}
              onClick={() => setPage((p) => p - 1)}
            >
              <ChevronLeft />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Pagina successiva"
              disabled={(page + 1) * 15 >= (tab === "Clienti" ? customers.length : filtered.length)}
              onClick={() => setPage((p) => p + 1)}
            >
              <ChevronRight />
            </Button>
          </div>
        )}
      </Panel>
      <Modal
        open={add}
        onClose={() => setAdd(false)}
        title="Registra un ordine"
        description="Registro manuale: non crea pagamenti, ordini Shopify o etichette di spedizione."
      >
        <form onSubmit={submit} className="space-y-4">
          <div className="form-field">
            <label>Prodotto</label>
            <select name="product" required>
              {state.products.map((p) => (
                <option key={p.id}>{p.name}</option>
              ))}
            </select>
            {!state.products.length && (
              <p className="text-warning">Aggiungi prima un prodotto nella ricerca.</p>
            )}
          </div>
          <div className="form-field">
            <label>Cliente / riferimento</label>
            <input name="customer" required maxLength={120} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="form-field">
              <label>Importo ordine (€)</label>
              <input name="total" type="number" min="0" step=".01" required />
            </div>
            <div className="form-field">
              <label>Data</label>
              <input
                name="date"
                type="date"
                defaultValue={new Date().toISOString().slice(0, 10)}
                required
              />
            </div>
          </div>
          <div className="form-field">
            <label>Informazioni di spedizione</label>
            <textarea name="shipping" placeholder="Riferimento o note di spedizione" />
          </div>
          <p className="text-xs text-muted-foreground">
            L’ordine non registra un ricavo. Registra eventuali incassi separatamente nel centro
            finanziario.
          </p>
          <Button type="submit" disabled={busy || !state.products.length} className="w-full">
            Salva ordine interno
          </Button>
        </form>
      </Modal>
      <Modal
        open={!!order}
        onClose={() => setDetail(null)}
        title={`Ordine #${order?.id ?? ""}`}
        description="Stato interno manuale, non sincronizzato con corrieri o pagamenti."
      >
        {order && (
          <form onSubmit={updateOrder} className="space-y-4">
            <p className="text-sm">
              {order.product} · {euro(order.total)}
            </p>
            <p className="text-xs text-muted-foreground">
              {order.customer} · {order.date}
            </p>
            <div className="form-field">
              <label>Stato registrato</label>
              <select name="status" defaultValue={order.status}>
                {["In lavorazione", "Spedito", "Consegnato", "Reso"].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Note di spedizione</label>
              <textarea name="shipping" defaultValue={order.shipping} />
            </div>
            <Button disabled={busy} type="submit" className="w-full">
              Aggiorna registro
            </Button>
            <Button
              variant="outline"
              type="button"
              disabled={busy || state.settings.stopped}
              onClick={refund}
              className="w-full"
            >
              Richiedi approvazione rimborso
            </Button>
          </form>
        )}
      </Modal>
    </>
  );
}
