import { useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { Plus, Search, Package, ArrowRight, Scale, ArrowLeft, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { useBusiness } from "@/features/business/provider";
import {
  productFinancials,
  productScore,
  productSchema,
  euro,
  newId,
  logChange,
  type Product,
} from "@/features/business/model";
import { Button } from "@/components/ui/button";
import { Panel, PageHeading, Modal, Empty, Status } from "./shared";
import { RealOpportunities } from "./opportunities";

export function Products() {
  const { state, change, busy } = useBusiness();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("Tutti");
  const [add, setAdd] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [compare, setCompare] = useState(false);
  const products = state.products
    .filter(
      (p) =>
        p.name.toLowerCase().includes(search.toLowerCase()) &&
        (filter === "Tutti" || p.status === filter),
    )
    .sort((a, b) => productScore(b) - productScore(a));
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const str = (key: string) => String(f.get(key) ?? "");
    const num = (key: string) => Number(f.get(key));
    const result = productSchema.safeParse({
      id: newId(),
      name: str("name"),
      category: str("category"),
      supplier: str("supplier"),
      description: str("description"),
      purchase: num("purchase"),
      price: num("price"),
      shipping: num("shipping"),
      fees: num("fees"),
      marketing: num("marketing"),
      demand: str("demand"),
      competition: str("competition"),
      status: "In ricerca",
      stock: 0,
    });
    if (!result.success) {
      toast.error(
        "Verifica i prezzi: il prezzo di vendita deve essere positivo e i costi non negativi.",
      );
      return;
    }
    if (
      await change((s) => {
        s.products.push(result.data);
        return logChange(s, `Prodotto aggiunto: ${result.data.name}`, "product");
      })
    ) {
      setAdd(false);
      toast.success("Prodotto aggiunto alla ricerca. Non è stato pubblicato.");
    }
  }
  return (
    <>
      <PageHeading
        title="Ricerca prodotti"
        subtitle="Valuta le opportunità. Confronta i margini. Scegli cosa approvare."
        action={
          <Button onClick={() => setAdd(true)}>
            <Plus />
            Nuovo prodotto
          </Button>
        }
      />
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <label className="flex min-w-60 items-center gap-2 rounded-md border border-border bg-card px-3 py-2">
          <Search size={15} className="text-muted-foreground" />
          <input
            aria-label="Cerca prodotti"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cerca un prodotto…"
            className="bg-transparent text-xs outline-none"
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <select
            aria-label="Stato prodotto"
            className="control-input w-auto text-xs"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            {["Tutti", "In ricerca", "Da approvare", "Approvato"].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
          <Button variant="outline" disabled={selected.length < 2} onClick={() => setCompare(true)}>
            <Scale />
            Confronta {selected.length > 0 && `(${selected.length})`}
          </Button>
        </div>
      </div>
      <Panel
        title="Opportunità e catalogo"
        subtitle="Punteggio trasparente: margine 50%, domanda 30%, concorrenza 20%."
        className="mt-5"
      >
        {products.length ? (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th></th>
                  <th>Prodotto / Fornitore</th>
                  <th>Prezzo</th>
                  <th>Margine lordo</th>
                  <th>Contributo / vendita</th>
                  <th>Punteggio</th>
                  <th>Stato</th>
                </tr>
              </thead>
              <tbody>
                {products.map((p) => {
                  const fin = productFinancials(p);
                  return (
                    <tr key={p.id}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Confronta ${p.name}`}
                          checked={selected.includes(p.id)}
                          onChange={(e) =>
                            setSelected((ids) =>
                              e.target.checked ? [...ids, p.id] : ids.filter((id) => id !== p.id),
                            )
                          }
                        />
                      </td>
                      <td>
                        <Link
                          to="/prodotti/$id"
                          params={{ id: p.id }}
                          className="flex items-center gap-3"
                        >
                          <span className="agent-symbol tone-blue">
                            <Package />
                          </span>
                          <div>
                            <p className="font-medium">{p.name}</p>
                            <p className="mt-1 text-[10px] text-muted-foreground">
                              {p.supplier} · {p.category}
                            </p>
                          </div>
                        </Link>
                      </td>
                      <td>{euro(p.price)}</td>
                      <td className="text-success">{fin.margin.toFixed(1)}%</td>
                      <td>{euro(fin.contribution)}</td>
                      <td>
                        <span className="status tone-violet">{productScore(p)}/100</span>
                      </td>
                      <td>
                        <Status value={p.status} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title="Nessun prodotto trovato."
            action={
              <Button onClick={() => setAdd(true)}>
                <Plus />
                Aggiungi prodotto
              </Button>
            }
          />
        )}
      </Panel>
      <RealOpportunities />
      <Modal
        open={add}
        onClose={() => setAdd(false)}
        title="Nuovo prodotto"
        description="Registra un’opportunità. Non vengono effettuati acquisti o pubblicazioni."
      >
        <form onSubmit={submit} className="space-y-4">
          <div className="form-field">
            <label htmlFor="product-name">Nome prodotto</label>
            <input id="product-name" name="name" required maxLength={120} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="form-field">
              <label>Categoria</label>
              <input name="category" required />
            </div>
            <div className="form-field">
              <label>Fornitore</label>
              <input name="supplier" required />
            </div>
          </div>
          <div className="form-field">
            <label>Descrizione / fonti della ricerca</label>
            <textarea name="description" required />
          </div>
          <div className="grid grid-cols-2 gap-4">
            {[
              ["purchase", "Costo di acquisto (€)"],
              ["price", "Prezzo di vendita (€)"],
              ["shipping", "Spedizione (€)"],
              ["fees", "Commissioni stimate (€)"],
              ["marketing", "Marketing per vendita (€)"],
            ].map(([name, label]) => (
              <div className="form-field" key={name}>
                <label>{label}</label>
                <input
                  name={name}
                  type="number"
                  min={name === "price" ? 0.01 : 0}
                  step=".01"
                  required
                  defaultValue={0}
                />
              </div>
            ))}
            {["demand", "competition"].map((name) => (
              <div className="form-field" key={name}>
                <label>{name === "demand" ? "Domanda stimata" : "Concorrenza stimata"}</label>
                <select name={name} defaultValue="Media">
                  <option>Alta</option>
                  <option>Media</option>
                  <option>Bassa</option>
                </select>
              </div>
            ))}
          </div>
          <Button type="submit" disabled={busy} className="w-full">
            {busy ? "Salvataggio…" : "Aggiungi alla ricerca"}
          </Button>
        </form>
      </Modal>
      <Modal
        open={compare}
        onClose={() => setCompare(false)}
        title="Confronto prodotti"
        description="Calcoli basati sui prezzi inseriti. Domanda e concorrenza sono valutazioni manuali."
      >
        <div className="space-y-4">
          {state.products
            .filter((p) => selected.includes(p.id))
            .map((p) => (
              <div key={p.id} className="border-b border-border pb-4">
                <h3 className="text-sm font-medium">{p.name}</h3>
                <div className="mt-3 grid grid-cols-3 gap-3 text-xs">
                  <div className="text-muted-foreground">
                    Prezzo<strong className="mt-1 block text-foreground">{euro(p.price)}</strong>
                  </div>
                  <div className="text-muted-foreground">
                    Margine
                    <strong className="mt-1 block text-success">
                      {productFinancials(p).margin.toFixed(1)}%
                    </strong>
                  </div>
                  <div className="text-muted-foreground">
                    Punteggio
                    <strong className="mt-1 block text-violet">{productScore(p)}/100</strong>
                  </div>
                </div>
              </div>
            ))}
        </div>
      </Modal>
    </>
  );
}
export function ProductDetail({ id }: { id: string }) {
  const { state, change, busy } = useBusiness();
  const p = state.products.find((p) => p.id === id);
  if (!p)
    return (
      <Empty
        title="Prodotto non trovato."
        action={
          <Button asChild variant="outline">
            <Link to="/prodotti">Torna ai prodotti</Link>
          </Button>
        }
      />
    );
  const f = productFinancials(p);
  async function request() {
    if (!p) return;
    if (
      await change((s) => {
        const product = s.products.find((x) => x.id === id);
        if (!product) return s;
        product.status = "Da approvare";
        s.approvals.push({
          id: newId(),
          title: product.name,
          agent: "product",
          amount: 0,
          status: "In attesa",
          kind: "product",
          target: id,
          date: new Date().toISOString().slice(0, 10),
        });
        return logChange(s, `Richiesta approvazione: ${product.name}`, "approval");
      })
    )
      toast.success("Richiesta inviata al centro approvazioni.");
  }
  return (
    <>
      <Button asChild variant="link" className="mb-5 px-0">
        <Link to="/prodotti">
          <ArrowLeft />
          Tutti i prodotti
        </Link>
      </Button>
      <PageHeading
        title={p.name}
        subtitle={`${p.category} · ${p.supplier}`}
        action={
          p.status === "In ricerca" ? (
            <Button disabled={busy || state.settings.stopped} onClick={request}>
              <ShieldCheck />
              Richiedi approvazione
            </Button>
          ) : (
            <Status value={p.status} />
          )
        }
      />
      <div className="mt-6 grid gap-5 lg:grid-cols-2">
        <Panel title="Valutazione finanziaria">
          <dl className="space-y-4 px-[22px] pb-6">
            {[
              ["Prezzo di vendita", p.price],
              ["Costo di acquisto", p.purchase],
              ["Spedizione stimata", p.shipping],
              ["Commissioni stimate", p.fees],
              ["Marketing stimato", p.marketing],
              ["Margine lordo", f.gross],
              ["Contributo stimato per vendita", f.contribution],
            ].map(([label, value]) => (
              <div
                key={String(label)}
                className="flex justify-between border-b border-border pb-3 text-xs"
              >
                <dt className="text-muted-foreground">{label}</dt>
                <dd>{euro(Number(value))}</dd>
              </div>
            ))}
          </dl>
        </Panel>
        <Panel title="Valutazione dell’opportunità">
          <div className="space-y-5 px-[22px] pb-6">
            <span className="status tone-violet">
              Punteggio deterministico · {productScore(p)}/100
            </span>
            <p className="text-xs leading-6 text-muted-foreground">{p.description}</p>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                Domanda: <strong>{p.demand}</strong>
              </div>
              <div>
                Concorrenza: <strong>{p.competition}</strong>
              </div>
              <div>
                Margine: <strong className="text-success">{f.margin.toFixed(1)}%</strong>
              </div>
              <div>
                Inventario: <strong>{p.stock} unità</strong>
              </div>
            </div>
            <p className="border-t border-border pt-4 text-xs leading-6 text-warning">
              {f.contribution <= 0
                ? "Rischio elevato: contributo per vendita non positivo."
                : p.competition === "Alta"
                  ? "Rischio: concorrenza elevata. Verifica domanda e fornitori con fonti reali."
                  : "Verifica qualità, affidabilità del fornitore e domanda prima di investire."}
            </p>
            <p className="text-[11px] text-muted-foreground">
              Il punteggio non è una ricerca AI. Nessun prodotto viene pubblicato automaticamente.
            </p>
          </div>
        </Panel>
      </div>
    </>
  );
}
