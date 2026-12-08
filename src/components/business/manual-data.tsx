import { useState, type FormEvent } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { saveOpportunityInputs } from "@/features/commerce/pipeline.functions";
import { CHANNELS } from "@/features/channels/catalog";
import { Button } from "@/components/ui/button";

type Saved = {
  salePriceGross?: number | null;
  purchaseUnit?: number | null;
  shippingToCustomer?: number | null;
  moq?: number | null;
  fees?: Record<string, { ratePct: number; fixed: number }>;
  aggiornatoIl?: string;
};
// Only channels without fees verified from an official source accept a manual fee.
const FEE_CHANNELS = CHANNELS.filter((c) => c.fees.commissionRate.value === null);
const FIELDS = [
  ["salePriceGross", "Prezzo di vendita (IVA inclusa) €"],
  ["purchaseUnit", "Costo di acquisto unitario €"],
  ["shippingToCustomer", "Spedizione al cliente €"],
  ["moq", "Quantità minima"],
] as const;

/** The owner completes missing economic data by hand; values are saved as "manuale" and margins are recomputed by the system. */
export function ManualData({
  id,
  saved,
  onSaved,
}: {
  id: string;
  saved: Saved | undefined;
  onSaved: () => void;
}) {
  const save = useServerFn(saveOpportunityInputs);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const num = (k: string) => {
      const v = String(f.get(k) ?? "").trim();
      return v === "" ? null : Number(v);
    };
    const fees: Record<string, { ratePct: number; fixed: number }> = { ...(saved?.fees ?? {}) };
    const ch = String(f.get("channel") ?? "");
    const rate = num("ratePct");
    if (ch && rate !== null) fees[ch] = { ratePct: rate, fixed: num("fixed") ?? 0 };
    setBusy(true);
    try {
      const r = await save({
        data: {
          opportunityId: id,
          manual: {
            salePriceGross: num("salePriceGross"),
            purchaseUnit: num("purchaseUnit"),
            shippingToCustomer: num("shippingToCustomer"),
            moq: num("moq"),
            fees,
          },
        },
      });
      if (!r.ok) toast.error(r.error);
      else {
        toast.success(
          r.calculable
            ? "Dati salvati come inserimento manuale: margini ricalcolati."
            : `Dati salvati. Mancano ancora: ${r.missing.join(", ")}.`,
        );
        onSaved();
      }
    } catch {
      toast.error("Dati non salvati. Controlla i valori e riprova.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="mt-3 rounded-md border border-border p-3">
      <summary className="cursor-pointer font-semibold">
        Completa o aggiorna i dati economici
      </summary>
      <form onSubmit={submit} className="mt-3 space-y-3">
        <p className="text-muted-foreground">
          Lascia vuoto un campo per usare il dato verificato dalle fonti. I valori che inserisci
          sono marcati «manuale», non «verificato», e non aumentano l'affidabilità dei dati.
          {saved?.aggiornatoIl && ` Ultimo inserimento: ${saved.aggiornatoIl.slice(0, 10)}.`}
        </p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {FIELDS.map(([k, label]) => (
            <div key={k} className="form-field">
              <label htmlFor={`${id}-${k}`}>{label}</label>
              <input
                id={`${id}-${k}`}
                name={k}
                type="number"
                min={k === "moq" ? 1 : 0}
                step={k === "moq" ? 1 : 0.01}
                defaultValue={saved?.[k] ?? ""}
              />
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="form-field">
            <label htmlFor={`${id}-channel`}>Commissioni del canale</label>
            <select id={`${id}-channel`} name="channel" defaultValue="">
              <option value="">Nessuna modifica</option>
              {FEE_CHANNELS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {saved?.fees?.[c.id]
                    ? ` (${saved.fees[c.id]!.ratePct}% + ${saved.fees[c.id]!.fixed} €)`
                    : ""}
                </option>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor={`${id}-rate`}>Commissione totale %</label>
            <input id={`${id}-rate`} name="ratePct" type="number" min={0} max={60} step={0.01} />
          </div>
          <div className="form-field">
            <label htmlFor={`${id}-fixed`}>Quota fissa per ordine €</label>
            <input id={`${id}-fixed`} name="fixed" type="number" min={0} max={100} step={0.01} />
          </div>
        </div>
        <Button size="sm" type="submit" disabled={busy}>
          Salva e ricalcola
        </Button>
      </form>
    </details>
  );
}
