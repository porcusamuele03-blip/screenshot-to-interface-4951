/**
 * Deterministic unit economics. The language model never computes these values.
 * Every input carries its status; a missing essential input makes the result
 * "non calcolabile" instead of being guessed. Contribution margin is NOT net profit.
 */
export type ValueStatus = "verificato" | "stima" | "parametro" | "manuale" | "mancante";
export type Input = { value: number | null; status: ValueStatus; note?: string };

export const known = (value: number, status: ValueStatus = "verificato", note?: string): Input => ({
  value,
  status,
  ...(note ? { note } : {}),
});
export const missing = (note?: string): Input => ({ value: null, status: "mancante", ...(note ? { note } : {}) });

export type ChannelFees = {
  commissionRate: Input; // fraction, e.g. 0.08
  commissionFixed: Input; // € per order
  commissionBase: "lordo" | "netto"; // base the channel applies the commission to
  paymentRate: Input;
  paymentFixed: Input;
  payoutDelayDays: Input;
};

export type EconomicsInput = {
  salePriceGross: Input; // price paid by the customer, VAT included
  purchaseUnit: Input; // supplier price per unit
  purchaseIncludesVat: boolean;
  shippingToCustomer: Input; // cost paid by the seller per order
  moq: Input; // minimum order quantity
  fees: ChannelFees;
  vatRate: number; // configurable hypothesis, e.g. 0.22
  purchaseVatDeductible: boolean;
  returnRate: number; // configurable hypothesis, fraction
  otherUnitCosts: number;
  fixedMonthly: number | null;
  expectedMonthlyUnits: number | null;
  budget: number; // commercial budget, ads excluded
};

// Documented pessimistic scenario assumptions (labeled as such in the UI).
export const PESSIMISTIC = { priceDropPct: 10, costRisePct: 10, returnRateMultiplier: 2 } as const;

const round = (n: number) => Math.round(n * 100) / 100;

export type Economics = {
  calculable: boolean;
  missing: string[];
  netPrice: number | null;
  unitCost: number | null;
  breakdown: Record<string, number>;
  contribution: number | null;
  marginPct: number | null;
  breakEvenGross: number | null;
  pessimisticContribution: number | null;
  initialCapital: number | null;
  budgetCompatible: boolean | null;
  operatingResultMonthly: number | null;
  notes: string[];
};

function unit(i: EconomicsInput, price: number, costMul: number, returnRate: number) {
  const v = i.vatRate;
  const net = price / (1 + v);
  const purchaseRaw = i.purchaseUnit.value! * costMul;
  const purchase =
    i.purchaseVatDeductible && i.purchaseIncludesVat ? purchaseRaw / (1 + v) : purchaseRaw;
  const shipping = i.shippingToCustomer.value! * costMul;
  const base = i.fees.commissionBase === "lordo" ? price : net;
  const commission = base * i.fees.commissionRate.value! + i.fees.commissionFixed.value!;
  const payment = price * i.fees.paymentRate.value! + i.fees.paymentFixed.value!;
  // A return costs the outbound shipping again plus the lost fees (prudent proxy).
  const returns = returnRate * (shipping + commission + payment);
  const cost = purchase + shipping + commission + payment + returns + i.otherUnitCosts;
  return { net, purchase, shipping, commission, payment, returns, cost };
}

export function computeEconomics(i: EconomicsInput): Economics {
  const need: [string, Input][] = [
    ["prezzo di vendita", i.salePriceGross],
    ["costo di acquisto", i.purchaseUnit],
    ["costo di spedizione", i.shippingToCustomer],
    ["commissione del canale", i.fees.commissionRate],
    ["commissione fissa del canale", i.fees.commissionFixed],
    ["commissione di pagamento", i.fees.paymentRate],
    ["quota fissa di pagamento", i.fees.paymentFixed],
  ];
  const absent = need.filter(([, v]) => v.value === null || !Number.isFinite(v.value)).map(([k]) => k);
  const notes = [
    `IVA ${Math.round(i.vatRate * 100)}% usata come parametro ipotetico configurabile, non come regola fiscale.`,
    i.purchaseVatDeductible
      ? "IVA sugli acquisti considerata detraibile (parametro)."
      : "IVA sugli acquisti considerata non detraibile (parametro).",
    `Tasso di resi ${Math.round(i.returnRate * 100)}% come parametro ipotetico.`,
    "Il margine di contribuzione non è l'utile netto: esclude imposte sul reddito e costi fissi.",
  ];
  const empty: Economics = {
    calculable: false,
    missing: absent,
    netPrice: null,
    unitCost: null,
    breakdown: {},
    contribution: null,
    marginPct: null,
    breakEvenGross: null,
    pessimisticContribution: null,
    initialCapital: null,
    budgetCompatible: null,
    operatingResultMonthly: null,
    notes,
  };
  if (absent.length || i.salePriceGross.value! <= 0) return empty;

  const price = i.salePriceGross.value!;
  const u = unit(i, price, 1, i.returnRate);
  const contribution = u.net - u.cost;
  // Break-even: contribution(g) is linear in g.
  const v = i.vatRate;
  const k = i.fees.commissionBase === "lordo" ? 1 : 1 / (1 + v);
  const rr = i.returnRate;
  const coef =
    1 / (1 + v) -
    (1 + rr) * (i.fees.commissionRate.value! * k + i.fees.paymentRate.value!);
  const fixedPart =
    u.purchase + u.shipping * (1 + rr) + (1 + rr) * (i.fees.commissionFixed.value! + i.fees.paymentFixed.value!) + i.otherUnitCosts;
  const breakEven = coef > 0 ? fixedPart / coef : null;
  const p = unit(
    i,
    price * (1 - PESSIMISTIC.priceDropPct / 100),
    1 + PESSIMISTIC.costRisePct / 100,
    Math.min(1, rr * PESSIMISTIC.returnRateMultiplier),
  );
  // Dropshipping: each order is paid to the supplier before the channel pays out.
  const moq = i.moq.value && i.moq.value > 0 ? i.moq.value : 1;
  const capital = moq * (u.purchase * (i.purchaseIncludesVat && i.purchaseVatDeductible ? 1 + v : 1) + u.shipping);
  if (moq > 1) notes.push(`Quantità minima ${moq}: il capitale iniziale include l'intero ordine minimo.`);
  if (i.fees.payoutDelayDays.value)
    notes.push(`Accredito del canale dopo circa ${i.fees.payoutDelayDays.value} giorni: il capitale resta impegnato fino ad allora.`);
  const operating =
    i.fixedMonthly !== null && i.expectedMonthlyUnits !== null
      ? round(contribution * i.expectedMonthlyUnits - i.fixedMonthly)
      : null;
  if (operating === null) notes.push("Risultato operativo non calcolabile: mancano costi fissi o volumi attesi.");
  return {
    calculable: true,
    missing: [],
    netPrice: round(u.net),
    unitCost: round(u.cost),
    breakdown: {
      acquisto: round(u.purchase),
      spedizione: round(u.shipping),
      commissione: round(u.commission),
      pagamento: round(u.payment),
      resi: round(u.returns),
      altri: round(i.otherUnitCosts),
    },
    contribution: round(contribution),
    marginPct: round((contribution / u.net) * 100),
    breakEvenGross: breakEven === null ? null : round(breakEven),
    pessimisticContribution: round(p.net - p.cost),
    initialCapital: round(capital),
    budgetCompatible: capital <= i.budget,
    operatingResultMonthly: operating,
    notes,
  };
}
