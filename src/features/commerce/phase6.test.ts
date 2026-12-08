import { afterEach, describe, expect, it, vi } from "vitest";
import { budgetPosition } from "@/features/business/treasury";
import { known, missing } from "@/features/business/economics";
import { recomputeWithManual } from "@/features/business/manual";
import { requestManagerPlan } from "@/features/business/manager.server";
import { exaSearch } from "@/features/business/research.server";
import { emptyState } from "@/features/business/model";
import { createRawModel } from "@/features/agents/provider.server";
import {
  ADAPTERS,
  AmbiguousOutcome,
  exportListing,
  type ListingDraft,
} from "@/features/channels/adapters";
import { connectedAdapters, integrationStatus } from "@/features/channels/connect.server";
import { shopifyAdapter } from "@/features/channels/shopify.server";
import { ebayAdapter } from "@/features/channels/ebay.server";
import { planAutonomy, recommendations, type AutoOpportunity } from "./autonomy";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("capital and liquidity", () => {
  const pos = (ledger: Parameters<typeof budgetPosition>[0]["ledger"]) =>
    budgetPosition({ declaredBudget: 100, ledger, approvals: [], aiCallsMonth: 0, exaEurMonth: 0 });

  it("a capital contribution is liquidity, never revenue or profit", () => {
    expect(pos([{ type: "capital", amount: 100 }])).toMatchObject({
      capital: 100,
      revenue: 0,
      profit: 0,
      liquidity: 100,
      available: 100,
    });
  });

  it("separates contributions, withdrawals, revenue, costs, liquidity and effective profit", () => {
    const p = pos([
      { type: "capital", amount: 100 },
      { type: "withdrawal", amount: 20 },
      { type: "revenue", amount: 50 },
      { type: "expense", amount: 30 },
    ]);
    expect(p).toMatchObject({
      capital: 100,
      withdrawals: 20,
      revenue: 50,
      costs: 30,
      profit: 20,
      liquidity: 100,
    });
  });

  it("committed sums reduce what is really available, capped by the declared budget", () => {
    const p = budgetPosition({
      declaredBudget: 100,
      ledger: [{ type: "capital", amount: 500 }],
      approvals: [{ kind: "acquisto", status: "approvata", amount: 70 }],
      aiCallsMonth: 0,
      exaEurMonth: 0,
    });
    expect(p).toMatchObject({ liquidity: 500, committed: 70, available: 30 });
  });
});

describe("manual economic data", () => {
  const base = {
    verified: {
      salePriceGross: known(29.9, "stima"),
      purchaseUnit: known(8),
      shippingToCustomer: missing(),
      moq: missing(),
    },
    settings: {
      model: "dropshipping" as const,
      budget: 100,
      vatRate: 22,
      purchaseVatDeductible: true,
      returnRate: 5,
      fixedMonthly: null,
    },
    supplierType: "grossista" as const,
    supplierVerified: true,
    complianceIssue: false,
    reliability: 75,
  };
  const none = {
    salePriceGross: null,
    purchaseUnit: null,
    shippingToCustomer: null,
    moq: null,
    fees: {},
  };

  it("stays not calculable while shipping is missing, and never guesses it", () => {
    const r = recomputeWithManual({ ...base, manual: none });
    expect(r.economics.calculable).toBe(false);
    expect(r.economics.missing).toContain("costo di spedizione");
  });

  it("becomes calculable with the owner's value, labelled manual and not verified", () => {
    const r = recomputeWithManual({ ...base, manual: { ...none, shippingToCustomer: 4.9 } });
    expect(r.economics.calculable).toBe(true);
    expect(r.origin).toMatchObject({
      shippingToCustomer: "manuale",
      purchaseUnit: "verificato",
      salePriceGross: "stima",
    });
    expect(r.economics.contribution).not.toBeNull();
  });

  it("a manual fee makes an unverified channel calculable but never overrides verified fees", () => {
    const manual = {
      ...none,
      shippingToCustomer: 4.9,
      fees: { ebay: { ratePct: 12, fixed: 0.35 }, own_store: { ratePct: 50, fixed: 9 } },
    };
    const without = recomputeWithManual({ ...base, manual: { ...none, shippingToCustomer: 4.9 } });
    const r = recomputeWithManual({ ...base, manual });
    const ch = (x: typeof r, id: string) => x.channels.find((c) => c.channel === id)!.economics;
    expect(ch(without, "ebay").calculable).toBe(false);
    expect(ch(r, "ebay").calculable).toBe(true);
    expect(ch(r, "own_store").contribution).toBe(ch(without, "own_store").contribution);
  });

  it("a loss stays a hard blocker whatever the owner enters", () => {
    const r = recomputeWithManual({ ...base, manual: { ...none, shippingToCustomer: 40 } });
    expect(r.classification).toBe("esclusa");
  });
});

describe("autonomous planning", () => {
  const now = new Date("2026-12-08T12:00:00Z");
  const opp = (o: Partial<AutoOpportunity>): AutoOpportunity => ({
    id: "o1",
    name: "Lampada",
    status: "proposta",
    classification: "da approfondire",
    potential: 60,
    reliability: 55,
    pricesCheckedAt: now.toISOString(),
    missing: [],
    ...o,
  });
  const plan = (o: Partial<Parameters<typeof planAutonomy>[0]> = {}) =>
    planAutonomy({
      now,
      everyDays: 7,
      lastRunAt: null,
      objective: "Margine oltre il 40%",
      model: "dropshipping",
      budget: 100,
      opportunities: [],
      usedKeys: [],
      ...o,
    });

  it("starts a new research with no product selected", () => {
    expect(plan()).toMatchObject({ tipo: "nuova_ricerca" });
  });

  it("is off at frequency 0 and waits for the configured interval", () => {
    expect(plan({ everyDays: 0 })).toBeNull();
    expect(plan({ lastRunAt: "2026-12-05T12:00:00Z" })).toBeNull();
    expect(plan({ lastRunAt: "2026-11-30T12:00:00Z" })).not.toBeNull();
  });

  it("re-evaluates obsolete data first, then looks for alternative suppliers for missing data", () => {
    const stale = opp({ id: "s", status: "selezionata", pricesCheckedAt: "2026-12-01T00:00:00Z" });
    const gap = opp({ id: "g", missing: ["costo di spedizione"] });
    expect(plan({ opportunities: [gap, stale] })).toMatchObject({ tipo: "rivalutazione" });
    const alt = plan({ opportunities: [gap] });
    expect(alt).toMatchObject({ tipo: "fornitori_alternativi", dedupeKey: "auto:alt:g" });
    expect(alt!.messaggio).toContain("costo di spedizione");
  });

  it("never repeats the same research, even when the owner forces a plan", () => {
    const gap = opp({ id: "g", missing: ["costo di spedizione"] });
    const first = plan({ opportunities: [gap] })!;
    const second = plan({ opportunities: [gap], usedKeys: [first.dedupeKey], force: true })!;
    expect(second.tipo).toBe("nuova_ricerca");
    expect(
      plan({ opportunities: [gap], usedKeys: [first.dedupeKey, second.dedupeKey], force: true }),
    ).toBeNull();
  });

  it("recommends without ever calling a low-reliability or excluded product a good choice", () => {
    const r = recommendations(
      [
        opp({ reliability: 55 }),
        opp({ id: "b", name: "Tappeto", reliability: 80 }),
        opp({ id: "c", name: "Sedia", classification: "esclusa", reliability: 90 }),
      ],
      now,
    );
    expect(r.find((x) => x.startsWith("Lampada"))).toContain("non è una raccomandazione");
    expect(r.find((x) => x.startsWith("Tappeto"))).toContain("puoi selezionarla tu");
    expect(r.find((x) => x.startsWith("Sedia"))).toContain("non selezionarla");
  });
});

describe("exports are sanitised", () => {
  const d: ListingDraft = {
    channel: "shopify",
    title: '=HYPERLINK("http://evil.example","clic")',
    description: '<script>alert(1)</script><img src=x onerror="steal()">',
    bullets: ["+39 formula", "<b>grassetto</b>"],
    category: "@cmd",
    priceGross: 19.9,
  };

  it("neutralises spreadsheet formulas in CSV cells", () => {
    const csv = exportListing(d, "csv").content;
    expect(csv).toContain(`"'=HYPERLINK`);
    expect(csv).toContain(`"'@cmd"`);
    const generic = exportListing({ ...d, channel: "subito" }, "csv").content;
    expect(generic).toContain(`"'+39 formula`);
  });

  it("escapes every HTML tag coming from generated or web text", () => {
    const csv = exportListing(d, "csv").content;
    expect(csv).not.toContain("<script");
    expect(csv).not.toContain("<img");
    expect(csv).not.toContain("<b>");
    expect(csv).toContain("<li>");
  });
});

describe("authorised integrations", () => {
  const draft: ListingDraft = {
    channel: "shopify",
    title: "Lampada",
    description: "<b>Bella</b>",
    bullets: ["LED"],
    category: "Casa",
    priceGross: 29.9,
  };
  const env = {
    COMMERCE_OWNER_ID: "owner-1",
    SHOPIFY_STORE_DOMAIN: "test.myshopify.com",
    SHOPIFY_ADMIN_TOKEN: "t",
  };

  it("credentials serve only the owner they are assigned to; otherwise the channel stays not connected", () => {
    expect(integrationStatus("owner-2", env).channels[0]).toMatchObject({
      configured: true,
      connected: false,
    });
    expect(connectedAdapters("owner-2", env)["shopify"]!.publish).toBeUndefined();
    expect(connectedAdapters("owner-1", env)["shopify"]!.publish).toBeDefined();
    expect(connectedAdapters("owner-1", {})["shopify"]!.publish).toBeUndefined();
    expect(integrationStatus("owner-1", env).channels[1]!.missing).toContain("EBAY_REFRESH_TOKEN");
  });

  function shop(o: { existing?: boolean; failAt?: string; scopes?: string[] } = {}) {
    const ops: string[] = [];
    const bodies: Record<string, { variables: Record<string, unknown> }> = {};
    const product = {
      id: "gid://shopify/Product/1",
      status: "DRAFT",
      onlineStoreUrl: null,
      variants: { nodes: [{ id: "v1" }] },
    };
    const f = (async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as {
        query: string;
        variables: Record<string, unknown>;
      };
      const op =
        /productCreate|productVariantsBulkUpdate|productUpdate|publishablePublish|publications|products\(|orders\(|currentAppInstallation/.exec(
          body.query,
        )![0];
      ops.push(op);
      bodies[op] = body;
      if (o.failAt === op) throw new DOMException("timeout", "TimeoutError");
      const data: Record<string, unknown> = {
        "products(": { products: { nodes: o.existing ? [product] : [] } },
        productCreate: { productCreate: { product, userErrors: [] } },
        productVariantsBulkUpdate: { productVariantsBulkUpdate: { userErrors: [] } },
        productUpdate: { productUpdate: { userErrors: [] } },
        publications: { publications: { nodes: [{ id: "pub1", name: "Online Store" }] } },
        publishablePublish: { publishablePublish: { userErrors: [] } },
        currentAppInstallation: {
          shop: { name: "Test" },
          currentAppInstallation: { accessScopes: (o.scopes ?? []).map((handle) => ({ handle })) },
        },
      };
      return new Response(JSON.stringify({ data: data[op] }));
    }) as unknown as typeof fetch;
    return {
      ops,
      bodies,
      a: shopifyAdapter(ADAPTERS["shopify"]!, { domain: "test.myshopify.com", token: "t" }, f),
    };
  }

  it("Shopify: creates a draft, sets the price, then makes it public, with escaped HTML", async () => {
    const s = shop();
    expect(await s.a.publish!(draft, "aie-key")).toEqual({ externalId: "gid://shopify/Product/1" });
    expect(s.ops).toEqual([
      "products(",
      "productCreate",
      "productVariantsBulkUpdate",
      "productUpdate",
      "publications",
      "publishablePublish",
    ]);
    const p = s.bodies["productCreate"]!.variables["p"] as {
      status: string;
      handle: string;
      descriptionHtml: string;
    };
    expect(p).toMatchObject({ status: "DRAFT", handle: "aie-key" });
    expect(p.descriptionHtml).not.toContain("<b>");
  });

  it("Shopify: a product left by an earlier attempt is reused, never created twice", async () => {
    const s = shop({ existing: true });
    await s.a.publish!(draft, "aie-key");
    expect(s.ops).not.toContain("productCreate");
  });

  it("Shopify: a timeout is reported as an ambiguous outcome, not as a failure to retry blindly", async () => {
    await expect(
      shop({ failAt: "productUpdate" }).a.publish!(draft, "aie-key"),
    ).rejects.toBeInstanceOf(AmbiguousOutcome);
  });

  it("Shopify: verification reports missing permissions and refuses a listing without price", async () => {
    expect(await shop({ scopes: ["write_products"] }).a.verify!()).toMatchObject({ ok: false });
    expect(
      await shop({ scopes: ["write_products", "read_orders", "write_publications"] }).a.verify!(),
    ).toMatchObject({ ok: true });
    expect(shop().a.precheck!({ ...draft, priceGross: null })).toContain("Prezzo non calcolabile");
  });

  function ebay(
    o: { offer?: { offerId: string; status: string; listing?: { listingId: string } } } = {},
  ) {
    const ops: string[] = [];
    const f = (async (url: string, init: RequestInit) => {
      const path = new URL(url).pathname;
      ops.push(`${init.method} ${path}`);
      if (path.endsWith("/oauth2/token"))
        return new Response(JSON.stringify({ access_token: "tok", expires_in: 7200 }));
      if (init.method === "PUT") return new Response(null, { status: 204 });
      if (init.method === "GET" && path.endsWith("/offer"))
        return o.offer
          ? new Response(JSON.stringify({ offers: [o.offer] }))
          : new Response("{}", { status: 404 });
      if (path.endsWith("/publish")) return new Response(JSON.stringify({ listingId: "110" }));
      return new Response(JSON.stringify({ offerId: "of1" }), { status: 201 });
    }) as unknown as typeof fetch;
    const cfg = {
      clientId: "c",
      clientSecret: "s",
      refreshToken: "r",
      production: false,
      marketplace: "EBAY_IT",
      fulfillmentPolicyId: "f",
      paymentPolicyId: "p",
      returnPolicyId: "r",
      locationKey: "l",
      categoryId: "1",
      quantity: 1,
    };
    return { ops, a: ebayAdapter(ADAPTERS["ebay"]!, cfg, f) };
  }
  const withImage = { ...draft, channel: "ebay", imageUrls: ["https://img.example/1.jpg"] };

  it("eBay: refuses before any call when the listing has no image", () => {
    expect(ebay().a.precheck!({ ...draft, channel: "ebay" })).toContain("immagine");
    expect(ebay().a.precheck!(withImage)).toBeNull();
  });

  it("eBay: item, unpublished offer, then publication on the sandbox host", async () => {
    const e = ebay();
    expect(await e.a.publish!(withImage, "aie-key")).toEqual({ externalId: "110" });
    expect(e.ops).toEqual([
      "POST /identity/v1/oauth2/token",
      "PUT /sell/inventory/v1/inventory_item/aie-key",
      "GET /sell/inventory/v1/offer",
      "POST /sell/inventory/v1/offer",
      "POST /sell/inventory/v1/offer/of1/publish",
    ]);
  });

  it("eBay: an already published offer is adopted, not published again", async () => {
    const e = ebay({
      offer: { offerId: "of9", status: "PUBLISHED", listing: { listingId: "777" } },
    });
    expect(await e.a.publish!(withImage, "aie-key")).toEqual({ externalId: "777" });
    expect(e.ops.filter((x) => x.startsWith("POST /sell"))).toEqual([]);
  });
});

describe("independence from the platform", () => {
  it("the Manager's free chat goes through the common provider, with no vendor SDK", async () => {
    const response = {
      summary: "s",
      verified: [],
      assumptions: [],
      unknowns: ["u"],
      plan: [{ step: "p", source: "f", outcome: "o" }],
    };
    let seen = "";
    await requestManagerPlan({
      state: emptyState(),
      message: "Valuta il mercato",
      model: async (req) => ((seen = req.name), { text: JSON.stringify(response), tokens: 3 }),
    }).catch(() => {});
    expect(seen).toBe("manager_research_plan");
  });

  it("an OpenAI-compatible provider is selected by configuration alone", async () => {
    vi.stubEnv("AI_PROVIDER", "openai-compatible");
    vi.stubEnv("AI_BASE_URL", "http://localhost:11434/v1/");
    vi.stubEnv("AI_API_KEY", "k");
    vi.stubEnv("AI_MODEL", "local-model");
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      urls.push(url);
      return new Response(
        JSON.stringify({ choices: [{ message: { content: "{}" } }], usage: { total_tokens: 5 } }),
      );
    });
    const model = await createRawModel();
    expect(await model({ name: "x", instructions: "i", input: "q", schema: {} })).toMatchObject({
      text: "{}",
      tokens: 5,
    });
    expect(urls).toEqual(["http://localhost:11434/v1/chat/completions"]);
  });

  it("Exa works with a direct key, without the Lovable connector", async () => {
    vi.stubEnv("EXA_API_KEY", "direct");
    vi.stubEnv("LOVABLE_API_KEY", "");
    vi.stubEnv("EXA_CONNECTION_KEY", "");
    const seen: { url: string; headers: Record<string, string> }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      seen.push({ url, headers: init.headers as Record<string, string> });
      return new Response(
        JSON.stringify({
          results: [{ url: "https://a.example/p", title: "T", highlights: ["x"] }],
          costDollars: { total: 0.007 },
        }),
      );
    });
    const r = await exaSearch("lampade da scrivania");
    expect(r.hits).toHaveLength(1);
    expect(seen[0]!.url).toBe("https://api.exa.ai/search");
    expect(seen[0]!.headers["x-api-key"]).toBe("direct");
    expect(seen[0]!.headers["Authorization"]).toBeUndefined();
  });
});
