import { AmbiguousOutcome, type ChannelAdapter, type ChannelOrder } from "./adapters";

/**
 * eBay Sell APIs adapter (official docs checked 2026-12-08):
 * Inventory API flow createOrReplaceInventoryItem → createOffer (unpublished = draft) → publishOffer;
 * publishing needs business policies (fulfillment, payment, return), an inventory location,
 * a category and at least one image. Orders come from the Fulfillment API.
 * EBAY_ENV=sandbox uses eBay's free test environment. The SKU is the idempotency key.
 */
export type EbayConfig = {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  production: boolean;
  marketplace: string; // EBAY_IT
  fulfillmentPolicyId: string;
  paymentPolicyId: string;
  returnPolicyId: string;
  locationKey: string;
  categoryId: string;
  quantity: number;
};
type Fetch = typeof fetch;

export function ebayAdapter(
  base: ChannelAdapter,
  cfg: EbayConfig,
  f: Fetch = fetch,
): ChannelAdapter {
  const host = cfg.production ? "https://api.ebay.com" : "https://api.sandbox.ebay.com";
  let cached: { token: string; until: number } | null = null;
  const send = async (url: string, init: RequestInit, allow404 = false) => {
    let res: Response;
    try {
      res = await f(url, { ...init, signal: AbortSignal.timeout(15_000) });
    } catch (e) {
      throw new AmbiguousOutcome(
        `eBay non ha risposto: ${e instanceof Error ? e.name : "errore di rete"}`,
      );
    }
    if (res.status >= 500 || res.status === 429)
      throw new AmbiguousOutcome(`eBay ha risposto ${res.status}`);
    if (res.status === 404 && allow404) return null;
    const text = await res.text();
    const body = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    if (!res.ok) {
      const m = (body["errors"] as { message?: string }[] | undefined)?.[0]?.message;
      throw new Error(
        `eBay ha rifiutato la richiesta (${res.status})${m ? `: ${m.slice(0, 200)}` : ""}.`,
      );
    }
    return body;
  };
  const token = async () => {
    if (cached && cached.until > Date.now()) return cached.token;
    const r = (await send(`${host}/identity/v1/oauth2/token`, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        authorization: `Basic ${btoa(`${cfg.clientId}:${cfg.clientSecret}`)}`,
      },
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: cfg.refreshToken }),
    })) as { access_token?: string; expires_in?: number };
    if (!r.access_token) throw new Error("eBay non ha rilasciato un token di accesso.");
    cached = {
      token: r.access_token,
      until: Date.now() + Math.max(60, (r.expires_in ?? 7200) - 300) * 1000,
    };
    return cached.token;
  };
  const api = async (method: string, path: string, body?: unknown, allow404 = false) =>
    send(
      `${host}${path}`,
      {
        method,
        headers: {
          authorization: `Bearer ${await token()}`,
          "content-type": "application/json",
          "content-language": "it-IT",
          "accept-language": "it-IT",
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
      allow404,
    );
  type Offer = { offerId: string; status: string; listing?: { listingId?: string } };
  const offer = async (key: string) => {
    const r = await api(
      "GET",
      `/sell/inventory/v1/offer?sku=${encodeURIComponent(key)}&marketplace_id=${cfg.marketplace}`,
      undefined,
      true,
    );
    return ((r?.["offers"] as Offer[] | undefined) ?? [])[0] ?? null;
  };
  const price = (v: number) => ({ price: { value: v.toFixed(2), currency: "EUR" } });
  return {
    ...base,
    precheck: (d) =>
      d.priceGross === null
        ? "Prezzo non calcolabile: l'inserzione non può essere inviata."
        : !d.imageUrls?.length
          ? "eBay richiede almeno un'immagine del prodotto: l'inserzione non ne contiene. Usa l'esportazione manuale."
          : null,
    async verify() {
      const p = await api("GET", "/sell/account/v1/privilege");
      return p?.["sellerRegistrationCompleted"]
        ? {
            ok: true,
            detail: `Account venditore eBay collegato (${cfg.production ? "produzione" : "ambiente di prova"}).`,
          }
        : {
            ok: false,
            detail: "Account eBay raggiunto, ma la registrazione come venditore non è completa.",
          };
    },
    async publish(d, key) {
      // PUT is idempotent by SKU; an offer left by a previous attempt is reused, never duplicated.
      await api("PUT", `/sell/inventory/v1/inventory_item/${encodeURIComponent(key)}`, {
        availability: { shipToLocationAvailability: { quantity: cfg.quantity } },
        condition: "NEW",
        product: {
          title: d.title,
          description: [d.description, ...d.bullets].join("\n"),
          imageUrls: d.imageUrls,
        },
      });
      let o = await offer(key);
      if (!o) {
        const c = await api("POST", "/sell/inventory/v1/offer", {
          sku: key,
          marketplaceId: cfg.marketplace,
          format: "FIXED_PRICE",
          availableQuantity: cfg.quantity,
          categoryId: cfg.categoryId,
          listingDescription: [d.description, ...d.bullets].join("\n"),
          listingPolicies: {
            fulfillmentPolicyId: cfg.fulfillmentPolicyId,
            paymentPolicyId: cfg.paymentPolicyId,
            returnPolicyId: cfg.returnPolicyId,
          },
          merchantLocationKey: cfg.locationKey,
          pricingSummary: price(d.priceGross!),
        });
        o = { offerId: String(c?.["offerId"] ?? ""), status: "UNPUBLISHED" };
        if (!o.offerId) throw new Error("eBay non ha restituito l'identificativo dell'offerta.");
      }
      if (o.status === "PUBLISHED" && o.listing?.listingId)
        return { externalId: o.listing.listingId };
      const pub = await api("POST", `/sell/inventory/v1/offer/${o.offerId}/publish`);
      const id = String(pub?.["listingId"] ?? "");
      if (!id) throw new Error("eBay non ha restituito l'identificativo dell'inserzione.");
      return { externalId: id };
    },
    async updatePrice(l, v) {
      const o = await offer(l.key);
      if (!o) throw new Error("eBay: offerta non trovata per questa inserzione.");
      await api("POST", "/sell/inventory/v1/bulk_update_price_quantity", {
        requests: [{ sku: l.key, offers: [{ offerId: o.offerId, ...price(v) }] }],
      });
    },
    async fetchOrders(since) {
      const r = await api(
        "GET",
        `/sell/fulfillment/v1/order?limit=50&filter=${encodeURIComponent(`creationdate:[${since}..]`)}`,
      );
      type O = {
        orderId: string;
        creationDate?: string;
        orderFulfillmentStatus?: string;
        orderPaymentStatus?: string;
        pricingSummary?: { total?: { value?: string; currency?: string } };
        lineItems?: { title?: string; quantity?: number; sku?: string }[];
      };
      return ((r?.["orders"] as O[] | undefined) ?? []).map((o): ChannelOrder => ({
        externalId: o.orderId,
        reference: o.orderId,
        status: [o.orderPaymentStatus, o.orderFulfillmentStatus].filter(Boolean).join(" · "),
        total: o.pricingSummary?.total?.value ? Number(o.pricingSummary.total.value) : null,
        currency: o.pricingSummary?.total?.currency ?? "EUR",
        placedAt: o.creationDate ?? null,
        items: (o.lineItems ?? []).map((i) => ({
          title: i.title ?? "",
          quantity: i.quantity ?? 0,
          sku: i.sku ?? "",
        })),
      }));
    },
  };
}
