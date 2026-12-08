import { AmbiguousOutcome, listingHtml, type ChannelAdapter, type ChannelOrder } from "./adapters";

/**
 * Shopify Admin GraphQL adapter (official docs checked 2026-12-08):
 * - auth: client credentials grant of a Dev Dashboard app installed on the owner's store, or a legacy admin token;
 * - productCreate creates a DRAFT, unpublished product; price via productVariantsBulkUpdate;
 * - going public = status ACTIVE + publishablePublish on the Online Store publication.
 * Never called without an approval spent for the exact listing. Works with a free development store.
 */
export type ShopifyConfig = {
  domain: string; // my-store.myshopify.com
  token?: string;
  clientId?: string;
  clientSecret?: string;
};
export const SHOPIFY_API = "2025-10";
export const SHOPIFY_SCOPES = ["write_products", "read_orders", "write_publications"];
type Fetch = typeof fetch;
type Gql = { data?: Record<string, unknown>; errors?: { message: string }[] };

export function shopifyAdapter(
  base: ChannelAdapter,
  cfg: ShopifyConfig,
  f: Fetch = fetch,
): ChannelAdapter {
  const host = `https://${cfg.domain.replace(/^https?:\/\//, "").replace(/\/.*$/, "")}`;
  let cached: { token: string; until: number } | null = null;
  const send = async (url: string, init: RequestInit) => {
    let res: Response;
    try {
      res = await f(url, { ...init, signal: AbortSignal.timeout(15_000) });
    } catch (e) {
      throw new AmbiguousOutcome(
        `Shopify non ha risposto: ${e instanceof Error ? e.name : "errore di rete"}`,
      );
    }
    if (res.status >= 500 || res.status === 429)
      throw new AmbiguousOutcome(`Shopify ha risposto ${res.status}`);
    if (!res.ok)
      throw new Error(
        `Shopify ha rifiutato la richiesta (${res.status}): credenziali o permessi da verificare.`,
      );
    return res.json() as Promise<unknown>;
  };
  const token = async () => {
    if (cfg.token) return cfg.token;
    if (cached && cached.until > Date.now()) return cached.token;
    const r = (await send(`${host}/admin/oauth/access_token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: cfg.clientId ?? "",
        client_secret: cfg.clientSecret ?? "",
      }),
    })) as { access_token?: string; expires_in?: number };
    if (!r.access_token) throw new Error("Shopify non ha rilasciato un token di accesso.");
    cached = {
      token: r.access_token,
      until: Date.now() + Math.max(60, (r.expires_in ?? 3600) - 300) * 1000,
    };
    return cached.token;
  };
  const gql = async (query: string, variables: Record<string, unknown> = {}) => {
    const r = (await send(`${host}/admin/api/${SHOPIFY_API}/graphql.json`, {
      method: "POST",
      headers: { "content-type": "application/json", "X-Shopify-Access-Token": await token() },
      body: JSON.stringify({ query, variables }),
    })) as Gql;
    if (r.errors?.length || !r.data)
      throw new Error(`Shopify: ${r.errors?.[0]?.message ?? "risposta senza dati"}`);
    return r.data;
  };
  const checked = (payload: unknown, what: string) => {
    const p = payload as { userErrors?: { message: string }[] } | null;
    if (!p || p.userErrors?.length)
      throw new Error(
        `Shopify (${what}): ${p?.userErrors?.[0]?.message ?? "operazione non eseguita"}`,
      );
    return p as Record<string, unknown>;
  };
  type Product = {
    id: string;
    status: string;
    onlineStoreUrl: string | null;
    variants: { nodes: { id: string }[] };
  };
  const fields = "id status onlineStoreUrl variants(first:1){nodes{id}}";
  const find = async (key: string) =>
    (
      (
        await gql(`query($q:String!){products(first:1,query:$q){nodes{${fields}}}}`, {
          q: `handle:${key}`,
        })
      )["products"] as { nodes: Product[] }
    ).nodes[0] ?? null;
  const setPrice = async (p: Product, price: number) => {
    const v = p.variants.nodes[0];
    if (!v) throw new Error("Shopify: variante del prodotto non trovata.");
    checked(
      (
        await gql(
          `mutation($id:ID!,$v:[ProductVariantsBulkInput!]!){productVariantsBulkUpdate(productId:$id,variants:$v){userErrors{message}}}`,
          { id: p.id, v: [{ id: v.id, price: price.toFixed(2) }] },
        )
      )["productVariantsBulkUpdate"],
      "prezzo",
    );
  };
  return {
    ...base,
    precheck: (d) =>
      d.priceGross === null ? "Prezzo non calcolabile: l'inserzione non può essere inviata." : null,
    async verify() {
      const d = await gql(`{shop{name} currentAppInstallation{accessScopes{handle}}}`);
      const scopes = (
        (d["currentAppInstallation"] as { accessScopes: { handle: string }[] } | null)
          ?.accessScopes ?? []
      ).map((s) => s.handle);
      const lacking = SHOPIFY_SCOPES.filter((s) => !scopes.includes(s));
      const name = (d["shop"] as { name: string }).name;
      return lacking.length
        ? {
            ok: false,
            detail: `Negozio «${name}» raggiunto, ma mancano i permessi: ${lacking.join(", ")}.`,
          }
        : { ok: true, detail: `Negozio «${name}» collegato con i permessi necessari.` };
    },
    async publish(d, key) {
      // A previous attempt may have created the product: the handle is the idempotency key.
      let p = await find(key);
      if (!p) {
        const created = checked(
          (
            await gql(
              `mutation($p:ProductCreateInput!){productCreate(product:$p){product{${fields}} userErrors{message}}}`,
              {
                p: {
                  title: d.title,
                  descriptionHtml: listingHtml(d),
                  handle: key,
                  productType: d.category,
                  status: "DRAFT",
                },
              },
            )
          )["productCreate"],
          "bozza",
        );
        p = created["product"] as Product;
      }
      await setPrice(p, d.priceGross!);
      if (p.status !== "ACTIVE")
        checked(
          (
            await gql(
              `mutation($p:ProductUpdateInput!){productUpdate(product:$p){userErrors{message}}}`,
              { p: { id: p.id, status: "ACTIVE" } },
            )
          )["productUpdate"],
          "attivazione",
        );
      const pubs = (
        (await gql(`{publications(first:25){nodes{id name}}}`))["publications"] as {
          nodes: { id: string; name: string }[];
        }
      ).nodes;
      const store = pubs.find((x) => /online store|negozio online/i.test(x.name));
      if (!store)
        throw new Error("Shopify: canale Negozio online non trovato tra le pubblicazioni.");
      checked(
        (
          await gql(
            `mutation($id:ID!,$i:[PublicationInput!]!){publishablePublish(id:$id,input:$i){userErrors{message}}}`,
            { id: p.id, i: [{ publicationId: store.id }] },
          )
        )["publishablePublish"],
        "pubblicazione",
      );
      return { externalId: p.id, ...(p.onlineStoreUrl ? { url: p.onlineStoreUrl } : {}) };
    },
    async updatePrice(l, price) {
      const p = (await gql(`query($id:ID!){product(id:$id){${fields}}}`, { id: l.externalId }))[
        "product"
      ] as Product | null;
      if (!p) throw new Error("Shopify: prodotto non trovato.");
      await setPrice(p, price);
    },
    async fetchOrders(since) {
      const d = await gql(
        `query($q:String!){orders(first:50,sortKey:CREATED_AT,reverse:true,query:$q){nodes{id name createdAt displayFinancialStatus displayFulfillmentStatus totalPriceSet{shopMoney{amount currencyCode}} lineItems(first:10){nodes{title quantity sku}}}}}`,
        { q: `created_at:>=${since}` },
      );
      type O = {
        id: string;
        name: string;
        createdAt: string;
        displayFinancialStatus: string | null;
        displayFulfillmentStatus: string | null;
        totalPriceSet: { shopMoney: { amount: string; currencyCode: string } };
        lineItems: { nodes: { title: string; quantity: number; sku: string | null }[] };
      };
      return (d["orders"] as { nodes: O[] }).nodes.map((o): ChannelOrder => ({
        externalId: o.id,
        reference: o.name,
        status: [o.displayFinancialStatus, o.displayFulfillmentStatus].filter(Boolean).join(" · "),
        total: Number(o.totalPriceSet.shopMoney.amount),
        currency: o.totalPriceSet.shopMoney.currencyCode,
        placedAt: o.createdAt,
        items: o.lineItems.nodes.map((i) => ({
          title: i.title,
          quantity: i.quantity,
          sku: i.sku ?? "",
        })),
      }));
    },
  };
}
