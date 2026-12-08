import { CHANNELS } from "./catalog";

export type ListingDraft = {
  channel: string;
  title: string;
  description: string;
  bullets: string[];
  category: string;
  priceGross: number | null; // null = non calcolabile, never a guessed price
};

/**
 * Common contract of every marketplace adapter. Preparation is always local;
 * the other capabilities exist only once an authorised integration is configured.
 * A missing method means "non collegato": nothing is simulated.
 */
export interface ChannelAdapter {
  channel: string;
  name: string;
  titleMax: number;
  prepare(d: ListingDraft): ListingDraft;
  publish?(d: ListingDraft): Promise<{ externalId: string }>;
  updatePrice?(externalId: string, priceGross: number): Promise<void>;
  fetchOrders?(since: string): Promise<unknown[]>;
  sync?(): Promise<void>;
}

// eBay's 80-character title limit is the only official one recorded; the others use an internal cap.
const TITLE_MAX: Record<string, number> = { ebay: 80 };

export const ADAPTERS: Record<string, ChannelAdapter> = Object.fromEntries(
  CHANNELS.map((c) => {
    const titleMax = TITLE_MAX[c.id] ?? 140;
    const a: ChannelAdapter = {
      channel: c.id,
      name: c.name,
      titleMax,
      prepare: (d) => ({
        ...d,
        channel: c.id,
        title: d.title.trim().slice(0, titleMax),
        description: d.description.trim().slice(0, 4000),
        bullets: d.bullets
          .map((b) => b.trim())
          .filter(Boolean)
          .slice(0, 5),
      }),
    };
    return [c.id, a];
  }),
);

export function capabilities(a: ChannelAdapter) {
  return {
    preparazione: true,
    pubblicazione: !!a.publish,
    prezzi: !!a.updatePrice,
    ordini: !!a.fetchOrders,
    sincronizzazione: !!a.sync,
  };
}
export const connectionLabel = (a: ChannelAdapter) => (a.publish ? "collegato" : "non collegato");

const csv = (cells: (string | number)[]) =>
  cells.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",");
const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);

/** Files the owner can upload or paste by hand. Shopify gets its product-import columns, as a draft. */
export function exportListing(d: ListingDraft, format: "csv" | "testo") {
  const price = d.priceGross === null ? "" : d.priceGross.toFixed(2);
  const name = `${d.channel}-${slug(d.title) || "inserzione"}`;
  if (format === "testo")
    return {
      filename: `${name}.txt`,
      mime: "text/plain;charset=utf-8",
      content: [
        `CANALE: ${ADAPTERS[d.channel]?.name ?? d.channel}`,
        `TITOLO: ${d.title}`,
        `CATEGORIA: ${d.category}`,
        `PREZZO: ${price ? `${price} €` : "non calcolabile — da definire"}`,
        "",
        d.description,
        "",
        ...d.bullets.map((b) => `• ${b}`),
      ].join("\n"),
    };
  const body = `<p>${d.description}</p>${d.bullets.length ? `<ul>${d.bullets.map((b) => `<li>${b}</li>`).join("")}</ul>` : ""}`;
  const rows =
    d.channel === "shopify"
      ? [
          csv(["Handle", "Title", "Body (HTML)", "Type", "Published", "Variant Price", "Status"]),
          csv([slug(d.title), d.title, body, d.category, "FALSE", price, "draft"]),
        ]
      : [
          csv(["canale", "titolo", "descrizione", "punti", "categoria", "prezzo_eur"]),
          csv([d.channel, d.title, d.description, d.bullets.join(" | "), d.category, price]),
        ];
  return { filename: `${name}.csv`, mime: "text/csv;charset=utf-8", content: rows.join("\r\n") };
}
