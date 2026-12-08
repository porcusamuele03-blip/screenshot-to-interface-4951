import { known, missing } from "@/features/business/economics";
import type { ChannelFees } from "@/features/business/economics";
import type { SalesChannel } from "./types";

const unknownFees = (): ChannelFees => ({
  commissionRate: missing("commissioni non verificate da fonte ufficiale"),
  commissionFixed: missing("commissioni non verificate da fonte ufficiale"),
  commissionBase: "lordo",
  paymentRate: missing(),
  paymentFixed: missing(),
  payoutDelayDays: missing(),
});

const STRIPE = "https://stripe.com/it/pricing/local-payment-methods";

/**
 * Channel catalog. Rules quote official pages checked on the date shown; they must
 * be verified again before any future commercial operation. No channel is connected.
 */
export const CHANNELS: SalesChannel[] = [
  {
    id: "own_store",
    name: "Negozio online proprietario",
    rules: {
      dropshipping: {
        status: "ammesso",
        reason:
          "Nessun regolamento di marketplace terzo; restano gli obblighi legali e fiscali del venditore.",
      },
      rivendita: { status: "ammesso", reason: "Nessun regolamento di marketplace terzo." },
    },
    sellerRequirements:
      "Partita IVA e obblighi per la vendita online a consumatori: da verificare con un consulente.",
    fees: {
      commissionRate: known(0, "verificato", "nessuna commissione di marketplace"),
      commissionFixed: known(0, "verificato", "nessuna commissione di marketplace"),
      commissionBase: "lordo",
      paymentRate: known(0.015, "verificato", "Stripe, carte standard SEE"),
      paymentFixed: known(0.25, "verificato", "Stripe, carte standard SEE"),
      payoutDelayDays: missing(),
    },
    feesNote:
      "Pagamenti: Stripe 1,5% + 0,25 € per carte standard SEE (carte premium 2,8% + 0,25 €). Costi della piattaforma del negozio esclusi.",
    technical: "solo valutazione",
    ruleSource: STRIPE,
    ruleCheckedAt: "2026-12-06",
  },
  {
    id: "shopify",
    name: "Shopify",
    rules: {},
    sellerRequirements: "Da verificare.",
    fees: unknownFees(),
    feesNote: "Piani e commissioni non verificati da fonte ufficiale.",
    technical: "non disponibile",
    ruleSource: null,
    ruleCheckedAt: null,
  },
  {
    id: "ebay",
    name: "eBay",
    rules: {
      dropshipping: {
        status: "da verificare",
        reason:
          "Ammesso solo con accordo con un grossista prima della pubblicazione; vietato acquistare da altri rivenditori o marketplace.",
      },
    },
    excludedSupplierTypes: ["rivenditore"],
    sellerRequirements: "Account venditore professionale; accordo scritto con il grossista.",
    fees: unknownFees(),
    feesNote: "Commissioni non verificate da fonte ufficiale.",
    technical: "non disponibile",
    ruleSource: "https://www.ebay.com/help/policies/selling-policies/drop-shipping-policy?id=4176",
    ruleCheckedAt: "2026-12-06",
  },
  {
    id: "amazon",
    name: "Amazon",
    rules: {
      dropshipping: {
        status: "da verificare",
        reason:
          "Il venditore deve essere l'unico venditore registrato su documenti e imballi e gestire i resi; vietato far spedire da un altro rivenditore.",
      },
    },
    excludedSupplierTypes: ["rivenditore"],
    sellerRequirements: "Account venditore Amazon; il fornitore deve consentire imballi neutri.",
    fees: unknownFees(),
    feesNote: "Commissioni non verificate da fonte ufficiale.",
    technical: "non disponibile",
    ruleSource:
      "https://sellercentral-europe.amazon.com/seller-forums/discussions/t/9bc38a9bcfabf574eb999862ec892dea",
    ruleCheckedAt: "2026-12-06",
  },
  {
    id: "vinted",
    name: "Vinted",
    rules: {
      dropshipping: {
        status: "escluso",
        reason:
          'Vietati articoli nuovi acquistati per la rivendita e articoli "ordinabili" non posseduti, anche per i venditori Pro.',
      },
      rivendita: {
        status: "escluso",
        reason: "Vietata la rivendita di stock nuovo acquistato per profitto.",
      },
    },
    sellerRequirements: "Account Pro per attività professionale.",
    fees: unknownFees(),
    feesNote: "Commissioni non verificate.",
    technical: "non disponibile",
    ruleSource: "https://www.vinted.it/help/1120",
    ruleCheckedAt: "2026-12-06",
  },
  {
    id: "subito",
    name: "Subito",
    rules: {},
    sellerRequirements: "Da verificare.",
    fees: unknownFees(),
    feesNote: "Regole e commissioni non verificate da fonte ufficiale.",
    technical: "non disponibile",
    ruleSource: null,
    ruleCheckedAt: null,
  },
];
