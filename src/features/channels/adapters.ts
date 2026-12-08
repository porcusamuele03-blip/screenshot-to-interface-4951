import { CHANNELS } from "./catalog";

export type ListingDraft = {
  channel: string;
  title: string;
  description: string;
  bullets: string[];
  category: string;
  priceGross: number | null; // null = non calcolabile, never a guessed price
  imageUrls?: string[];
};

export type ChannelOrder = {
  externalId: string;
  reference: string;
  status: string;
  total: number | null;
  currency: string;
  placedAt: string | null;
  items: { title: string; quantity: number; sku: string }[];
};

/** The marketplace may or may not have executed the call (timeout, network, 5xx): reconcile, never repeat blindly. */
export class AmbiguousOutcome extends Error {}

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
  /** Local check before the approval is spent; returns the reason when the listing cannot be sent. */
  precheck?(d: ListingDraft): string | null;
  verify?(): Promise<{ ok: boolean; detail: string }>;
  /** Idempotent by key: finds what a previous attempt created before creating anything. Draft first, then public. */
  publish?(d: ListingDraft, key: string): Promise<{ externalId: string; url?: string }>;
  updatePrice?(l: { externalId: string; key: string }, priceGross: number): Promise<void>;
  fetchOrders?(since: string): Promise<ChannelOrder[]>;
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
    sincronizzazione: !!a.fetchOrders,
  };
}
export const connectionLabel = (a: ChannelAdapter) => (a.publish ? "collegato" : "non collegato");

/** Spreadsheet formula injection: a cell starting with = + - @ tab or CR is neutralised with a leading apostrophe. */
export const csvCell = (c: string | number) => {
  // eslint-disable-next-line no-control-regex -- control characters are stripped on purpose
  const v = String(c).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
  return `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;
};
const csv = (cells: (string | number)[]) => cells.map(csvCell).join(",");
export const escapeHtml = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** Listing body as HTML: every text is escaped, so no tag or script from a web source survives. */
export const listingHtml = (d: ListingDraft) =>
  `<p>${escapeHtml(d.description)}</p>${d.bullets.length ? `<ul>${d.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join("")}</ul>` : ""}`;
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
  const body = listingHtml(d);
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
