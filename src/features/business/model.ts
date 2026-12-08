import { z } from "zod";

export const defaultCommerce = {
  model: "dropshipping" as const,
  budget: 100,
  vatRate: 22,
  purchaseVatDeductible: true,
  returnRate: 10,
  fixedMonthly: null,
};

export const productSchema = z.object({
  id: z.string(),
  name: z.string().min(1),
  category: z.string(),
  supplier: z.string(),
  description: z.string(),
  purchase: z.number().nonnegative(),
  price: z.number().positive(),
  shipping: z.number().nonnegative(),
  fees: z.number().nonnegative(),
  marketing: z.number().nonnegative(),
  demand: z.enum(["Alta", "Media", "Bassa"]),
  competition: z.enum(["Alta", "Media", "Bassa"]),
  status: z.enum(["In ricerca", "Da approvare", "Approvato"]),
  stock: z.number().int().nonnegative(),
});
export const taskSchema = z.object({
  id: z.string(),
  title: z.string().min(1),
  agent: z.string(),
  status: z.enum(["In attesa", "In corso", "Completata", "In pausa"]),
  date: z.string(),
  mode: z.literal("controlled"),
});
export const approvalSchema = z.object({
  id: z.string(),
  title: z.string(),
  agent: z.string(),
  amount: z.number().nonnegative(),
  status: z.enum(["In attesa", "Approvata", "Rifiutata"]),
  kind: z.enum(["product", "budget", "external"]),
  target: z.string(),
  date: z.string(),
});
export const stateSchema = z.object({
  version: z.literal(1),
  settings: z.object({
    name: z.string().min(1),
    description: z.string(),
    objective: z.string(),
    currency: z.literal("EUR"),
    budget: z.number().nonnegative(),
    operationLimit: z.number().nonnegative(),
    stopped: z.boolean(),
    notifications: z.boolean(),
    // Periodic autonomy: off unless the owner turns it on. It only analyses, prepares and proposes.
    autonomy: z.boolean().default(false),
    // Days between autonomous researches planned by the Manager (0 = never).
    researchEveryDays: z.number().int().min(0).max(30).default(7),
    // Channels whose rules the owner personally confirmed for the current business model.
    confirmedChannels: z.array(z.string()).default([]),
    // Commercial parameters (Fase 3). Budget excludes advertising; VAT and returns are configurable hypotheses.
    commerce: z
      .object({
        model: z.enum(["dropshipping", "rivendita", "usato_privato"]),
        budget: z.number().nonnegative(),
        vatRate: z.number().min(0).max(50),
        purchaseVatDeductible: z.boolean(),
        returnRate: z.number().min(0).max(100),
        fixedMonthly: z.number().nonnegative().nullable(),
      })
      .default(defaultCommerce),
  }),
  products: z.array(productSchema),
  tasks: z.array(taskSchema),
  approvals: z.array(approvalSchema),
  ledger: z.array(
    z.object({
      id: z.string(),
      date: z.string(),
      // capital = owner contribution, withdrawal = owner draw: neither is revenue, cost or profit.
      type: z.enum(["revenue", "expense", "capital", "withdrawal"]),
      category: z.string(),
      description: z.string(),
      amount: z.number().nonnegative(),
    }),
  ),
  orders: z.array(
    z.object({
      id: z.string(),
      product: z.string(),
      customer: z.string(),
      date: z.string(),
      total: z.number().nonnegative(),
      status: z.enum(["Consegnato", "In lavorazione", "Spedito", "Reso"]),
      shipping: z.string(),
    }),
  ),
  agents: z.array(z.object({ id: z.string(), enabled: z.boolean() })),
  activity: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      detail: z.string(),
      date: z.string(),
      type: z.enum(["task", "approval", "security", "product", "finance", "settings"]),
    }),
  ),
  conversations: z.array(
    z.object({
      id: z.string(),
      role: z.enum(["owner", "manager"]),
      text: z.string(),
      date: z.string(),
      researchId: z.string().optional(),
    }),
  ),
  sessions: z.number().nonnegative(),
});
export type BusinessState = z.infer<typeof stateSchema>;
export type Product = z.infer<typeof productSchema>;
export type Task = z.infer<typeof taskSchema>;
export const euro = (value: number) =>
  new Intl.NumberFormat("it-IT", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 2,
  }).format(value);
export const compactEuro = (value: number) =>
  new Intl.NumberFormat("it-IT", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 0,
  }).format(value);
export function productFinancials(
  p: Pick<Product, "price" | "purchase" | "shipping" | "fees" | "marketing">,
) {
  const gross = p.price - p.purchase;
  return {
    gross,
    margin: p.price > 0 ? (gross / p.price) * 100 : 0,
    contribution: gross - p.shipping - p.fees - p.marketing,
  };
}
export function productScore(p: Product) {
  const f = productFinancials(p);
  return Math.round(
    Math.max(
      0,
      Math.min(
        100,
        f.margin * 0.5 +
          (p.demand === "Alta" ? 30 : p.demand === "Media" ? 15 : 5) +
          (p.competition === "Bassa" ? 20 : p.competition === "Media" ? 10 : 0),
      ),
    ),
  );
}
export function metrics(state: BusinessState, start = "") {
  const rows = state.ledger.filter((r) => r.date >= start);
  const revenue = rows.filter((r) => r.type === "revenue").reduce((sum, r) => sum + r.amount, 0);
  const expenses = rows.filter((r) => r.type === "expense").reduce((sum, r) => sum + r.amount, 0);
  const orders = state.orders.filter((r) => r.date >= start);
  return {
    revenue,
    expenses,
    profit: revenue - expenses,
    orders: orders.length,
    customers: new Set(orders.map((o) => o.customer)).size,
    conversion: state.sessions > 0 ? (orders.length / state.sessions) * 100 : 0,
    available: Math.max(
      0,
      state.settings.budget -
        state.ledger.filter((r) => r.type === "expense").reduce((sum, r) => sum + r.amount, 0),
    ),
  };
}
export function approvalAllowed(amount: number, state: BusinessState) {
  return (
    !state.settings.stopped &&
    Number.isFinite(amount) &&
    amount >= 0 &&
    amount <= state.settings.operationLimit &&
    amount <= metrics(state).available
  );
}
export function emptyState(): BusinessState {
  return {
    version: 1,
    settings: {
      name: "La mia azienda",
      description: "",
      objective: "",
      currency: "EUR",
      budget: 0,
      operationLimit: 0,
      stopped: false,
      notifications: true,
      autonomy: false,
      researchEveryDays: 7,
      confirmedChannels: [],
      commerce: { ...defaultCommerce },
    },
    products: [],
    tasks: [],
    approvals: [],
    ledger: [],
    orders: [],
    agents: agentDefinitions.map((a) => ({ id: a.id, enabled: true })),
    activity: [],
    conversations: [],
    sessions: 0,
  };
}
export const agentDefinitions = [
  {
    id: "market",
    name: "Ricerca di mercato",
    description: "Opportunità, domanda e analisi competitiva.",
    icon: "search",
    color: "blue",
    responsibilities: ["Analisi dei mercati", "Confronto concorrenti", "Valutazione dei rischi"],
  },
  {
    id: "product",
    name: "Ricerca prodotti",
    description: "Prodotti, fornitori e opportunità di margine.",
    icon: "box",
    color: "violet",
    responsibilities: ["Confronto fornitori", "Calcolo dei margini", "Classifica opportunità"],
  },
  {
    id: "marketing",
    name: "Marketing",
    description: "Strategie, contenuti e campagne.",
    icon: "megaphone",
    color: "amber",
    responsibilities: ["Bozze pubblicitarie", "Contenuti social", "Analisi campagne"],
  },
  {
    id: "sales",
    name: "Vendite",
    description: "Catalogo, ordini e conversioni.",
    icon: "cart",
    color: "green",
    responsibilities: ["Monitoraggio ordini", "Analisi conversioni", "Proposte di prezzo"],
  },
  {
    id: "support",
    name: "Assistenza clienti",
    description: "Richieste, risposte ed escalation.",
    icon: "message",
    color: "pink",
    responsibilities: ["Classificazione richieste", "Bozze di risposta", "Segnalazione reclami"],
  },
  {
    id: "finance",
    name: "Finanza",
    description: "Bilanci, budget e controllo dei costi.",
    icon: "wallet",
    color: "cyan",
    responsibilities: ["Calcolo risultati", "Monitoraggio budget", "Report finanziari"],
  },
] as const;
export function demoState(): BusinessState {
  const s = emptyState();
  s.settings = {
    ...s.settings,
    name: "AI Entrepreneur",
    objective: "Sviluppare un catalogo e-commerce sostenibile con margine lordo superiore al 40%.",
    budget: 15000,
    operationLimit: 500,
  };
  s.products = [
    [
      "p1",
      "Lampada da scrivania LED",
      "Casa & ufficio",
      "Lumina Supply",
      16,
      49.9,
      4.5,
      1.7,
      6,
      "Alta",
      "Media",
      "Approvato",
      42,
    ],
    [
      "p2",
      "Borraccia termica 750 ml",
      "Lifestyle",
      "EcoSource",
      9,
      29.9,
      3.5,
      1.1,
      4,
      "Alta",
      "Alta",
      "Approvato",
      68,
    ],
    [
      "p3",
      "Supporto laptop in alluminio",
      "Accessori tech",
      "DeskLab",
      12,
      39.9,
      4,
      1.4,
      5,
      "Alta",
      "Media",
      "Approvato",
      31,
    ],
    [
      "p4",
      "Organizer da scrivania",
      "Casa & ufficio",
      "DeskLab",
      7,
      24.9,
      3,
      0.9,
      3,
      "Media",
      "Bassa",
      "Approvato",
      54,
    ],
    [
      "p5",
      "Caricatore wireless 3-in-1",
      "Accessori tech",
      "Volt Supply",
      22,
      69.9,
      4.5,
      2.2,
      9,
      "Alta",
      "Alta",
      "Da approvare",
      0,
    ],
    [
      "p6",
      "Set accessori da viaggio",
      "Lifestyle",
      "TravelWorks",
      14,
      44.9,
      4,
      1.5,
      5,
      "Media",
      "Bassa",
      "In ricerca",
      0,
    ],
  ].map((row) =>
    productSchema.parse({
      id: row[0],
      name: row[1],
      category: row[2],
      supplier: row[3],
      description:
        "Scheda dimostrativa: prezzi e domanda sono ipotesi, non dati di mercato verificati.",
      purchase: row[4],
      price: row[5],
      shipping: row[6],
      fees: row[7],
      marketing: row[8],
      demand: row[9],
      competition: row[10],
      status: row[11],
      stock: row[12],
    }),
  );
  const revenues = [
    420, 620, 510, 890, 740, 980, 660, 1120, 920, 1300, 1110, 1660, 1200, 1840, 1620, 1710, 2040,
    1380, 2110, 0,
  ];
  const sum = revenues.reduce((a, b) => a + b, 0);
  revenues[19] = 24850 - sum;
  s.ledger = revenues.flatMap((amount, i) => [
    {
      id: `r${i}`,
      date: `2026-11-${String(i + 10).padStart(2, "0")}`,
      type: "revenue" as const,
      category: "Vendite",
      description: "Vendite dimostrative",
      amount,
    },
    {
      id: `e${i}`,
      date: `2026-11-${String(i + 10).padStart(2, "0")}`,
      type: "expense" as const,
      category: i % 3 === 0 ? "Marketing" : i % 3 === 1 ? "Prodotti" : "Operatività",
      description: "Costo dimostrativo",
      amount: 417,
    },
  ]);
  s.orders = Array.from({ length: 186 }, (_, i) => ({
    id: `DEMO-${1040 + i}`,
    product: s.products[i % 4]?.name ?? "Prodotto demo",
    customer: `Cliente demo ${(i % 128) + 1}`,
    date: `2026-11-${String((i % 20) + 10).padStart(2, "0")}`,
    total: i === 185 ? 24850 - 133.6 * 185 : 133.6,
    status:
      i % 8 === 0
        ? ("In lavorazione" as const)
        : i % 5 === 0
          ? ("Spedito" as const)
          : ("Consegnato" as const),
    shipping: "Spedizione simulata — nessuna etichetta reale",
  }));
  s.sessions = 6840;
  s.tasks = [
    {
      id: "t1",
      title: "Analisi del mercato accessori tech",
      agent: "market",
      status: "In corso",
      date: "2026-11-30",
      mode: "controlled",
    },
    {
      id: "t2",
      title: "Valutazione di 5 nuovi prodotti",
      agent: "product",
      status: "In corso",
      date: "2026-11-30",
      mode: "controlled",
    },
    {
      id: "t3",
      title: "Preparare il piano marketing di dicembre",
      agent: "marketing",
      status: "In attesa",
      date: "2026-12-03",
      mode: "controlled",
    },
    {
      id: "t4",
      title: "Riepilogo finanziario di novembre",
      agent: "finance",
      status: "Completata",
      date: "2026-11-30",
      mode: "controlled",
    },
  ];
  s.approvals = [
    {
      id: "a1",
      title: "Campagna Meta Ads · Accessori tech",
      agent: "marketing",
      amount: 350,
      status: "In attesa",
      kind: "external",
      target: "",
      date: "2026-11-30",
    },
    {
      id: "a2",
      title: "Caricatore wireless 3-in-1",
      agent: "product",
      amount: 0,
      status: "In attesa",
      kind: "product",
      target: "p5",
      date: "2026-11-30",
    },
    {
      id: "a3",
      title: "Acquisto campioni · DeskLab",
      agent: "product",
      amount: 85,
      status: "In attesa",
      kind: "external",
      target: "",
      date: "2026-11-30",
    },
  ];
  s.activity = [
    {
      id: "l1",
      title: "Analisi prodotti aggiornata",
      detail: "Ricerca prodotti · Simulazione",
      date: "2026-11-30T15:42:00Z",
      type: "product",
    },
    {
      id: "l2",
      title: "Nuova campagna da approvare",
      detail: "Marketing · Proposta dimostrativa",
      date: "2026-11-30T15:28:00Z",
      type: "approval",
    },
    {
      id: "l3",
      title: "Report finanziario disponibile",
      detail: "Finanza · Calcolo su dati demo",
      date: "2026-11-30T15:10:00Z",
      type: "finance",
    },
    {
      id: "l4",
      title: "Obiettivo aziendale aggiornato",
      detail: "AI Manager · Scenario dimostrativo",
      date: "2026-11-30T14:55:00Z",
      type: "settings",
    },
  ];
  return s;
}
export function newId() {
  return crypto.randomUUID();
}
export function logChange(
  s: BusinessState,
  title: string,
  type: BusinessState["activity"][number]["type"],
  detail = "Operazione registrata dal proprietario",
) {
  s.activity.unshift({ id: newId(), title, type, detail, date: new Date().toISOString() });
  s.activity = s.activity.slice(0, 200);
  return s;
}
export function pageHead(name: string) {
  const title = `${name} | AI Entrepreneur`;
  const description = `${name}: centro operativo aziendale AI Entrepreneur, con controllo del proprietario e dati dimostrativi dichiarati.`;
  return {
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  };
}
