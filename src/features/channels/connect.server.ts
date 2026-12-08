import { ADAPTERS, type ChannelAdapter } from "./adapters";
import { ebayAdapter } from "./ebay.server";
import { shopifyAdapter } from "./shopify.server";

/**
 * Authorised integrations. Credentials live only in server environment variables and belong to one
 * owner (COMMERCE_OWNER_ID): no other account of this installation can reach the owner's stores.
 * A channel without complete credentials stays "non collegato" and nothing is simulated.
 */
type Env = Record<string, string | undefined>;
const need = (env: Env, names: string[]) => names.filter((n) => !env[n]?.trim());

export function integrationStatus(ownerId: string, env: Env = process.env) {
  const authorised = !!env["COMMERCE_OWNER_ID"] && env["COMMERCE_OWNER_ID"] === ownerId;
  const shopify = [
    ...need(env, ["SHOPIFY_STORE_DOMAIN"]),
    ...(env["SHOPIFY_ADMIN_TOKEN"]
      ? []
      : need(env, ["SHOPIFY_CLIENT_ID", "SHOPIFY_CLIENT_SECRET"])),
  ];
  const ebay = need(env, [
    "EBAY_CLIENT_ID",
    "EBAY_CLIENT_SECRET",
    "EBAY_REFRESH_TOKEN",
    "EBAY_FULFILLMENT_POLICY_ID",
    "EBAY_PAYMENT_POLICY_ID",
    "EBAY_RETURN_POLICY_ID",
    "EBAY_LOCATION_KEY",
    "EBAY_CATEGORY_ID",
  ]);
  const row = (channel: string, missing: string[], note: string) => ({
    channel,
    name: ADAPTERS[channel]?.name ?? channel,
    configured: missing.length === 0,
    connected: missing.length === 0 && authorised,
    missing,
    note,
  });
  return {
    authorised,
    channels: [
      row("shopify", shopify, "Negozio di sviluppo gratuito utilizzabile per le prove."),
      row(
        "ebay",
        ebay,
        env["EBAY_ENV"] === "production"
          ? "Ambiente di produzione."
          : "Ambiente di prova (sandbox) finché EBAY_ENV non è «production».",
      ),
    ],
  };
}

export function connectedAdapters(
  ownerId: string,
  env: Env = process.env,
  f: typeof fetch = fetch,
): Record<string, ChannelAdapter> {
  const s = integrationStatus(ownerId, env);
  const out = { ...ADAPTERS };
  const on = (c: string) => s.channels.find((x) => x.channel === c)?.connected;
  if (on("shopify"))
    out["shopify"] = shopifyAdapter(
      ADAPTERS["shopify"]!,
      {
        domain: env["SHOPIFY_STORE_DOMAIN"]!,
        ...(env["SHOPIFY_ADMIN_TOKEN"]
          ? { token: env["SHOPIFY_ADMIN_TOKEN"] }
          : { clientId: env["SHOPIFY_CLIENT_ID"]!, clientSecret: env["SHOPIFY_CLIENT_SECRET"]! }),
      },
      f,
    );
  if (on("ebay"))
    out["ebay"] = ebayAdapter(
      ADAPTERS["ebay"]!,
      {
        clientId: env["EBAY_CLIENT_ID"]!,
        clientSecret: env["EBAY_CLIENT_SECRET"]!,
        refreshToken: env["EBAY_REFRESH_TOKEN"]!,
        production: env["EBAY_ENV"] === "production",
        marketplace: env["EBAY_MARKETPLACE_ID"] || "EBAY_IT",
        fulfillmentPolicyId: env["EBAY_FULFILLMENT_POLICY_ID"]!,
        paymentPolicyId: env["EBAY_PAYMENT_POLICY_ID"]!,
        returnPolicyId: env["EBAY_RETURN_POLICY_ID"]!,
        locationKey: env["EBAY_LOCATION_KEY"]!,
        categoryId: env["EBAY_CATEGORY_ID"]!,
        quantity: Math.max(1, Number(env["EBAY_QUANTITY"]) || 1),
      },
      f,
    );
  return out;
}
