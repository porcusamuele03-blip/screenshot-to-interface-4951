# Fase 3 — Agente Prodotti e fornitori, struttura multicanale

Approvato con integrazioni. Esecuzione in un'unica sessione: blocco A → B → C, test dopo ogni blocco; stop e segnalazione su problemi critici di sicurezza, integrità dati o regressioni.

## 1. Architettura attuale (verificata)
Spazio aziendale in un JSON versionato per proprietario; regole pure in `model.ts`; Manager via `askManager` con limiti condivisi; Ricerca di mercato con quote atomiche `start_market_research`, Exa lato server, citazioni verificate, tabelle `market_research`, `research_sources`, `api_usage`, recupero in chat. Mancano: fornitori, offerte, canali, affidabilità, quote AI, arresto durante l'esecuzione.

## 2. Architettura
```text
Proprietario ─> Manager AI ─┬─> Ricerca di mercato
   (max 2 agenti, prof. 1)  └─> Prodotti e fornitori
                                 │ riuso dati validi │ Exa (quote invariate)
                                 ▼
                 estrazione AI di fatti citati
                                 ▼
     verifica server (citazione, numero, valuta, unità, quantità, contesto)
                                 ▼
  calcoli deterministici: economia, canali, 2 punteggi, criteri bloccanti
                                 ▼
          salvataggio ─> confronto Manager ─> approvazione interna
```
Motore comune `agents/runner.server.ts`: quote, costi, timeout, deduplica, arresto, stati, errori, recupero, condivisione dati autorizzata. Registro agenti estendibile agli altri quattro; predisposto per esecuzioni programmate non attivate. Nessun agente delega ad altri.

## 3. File
Nuovi: `src/features/agents/{registry.ts,runner.server.ts}`, `src/features/business/{sourcing.ts,sourcing.server.ts,economics.ts,reliability.ts}`, `src/features/channels/{types.ts,catalog.ts,assess.ts}`, test relativi.
Modificati: `manager.ts`, `manager.server.ts`, `manager.functions.ts`, `research.server.ts` (sul motore comune, comportamento invariato), `model.ts` (agente product abilitabile, parametri commerciali: dropshipping, 100 € esclusa pubblicità, IVA ipotetica 22% configurabile), `products.tsx` (sezione "Opportunità reali"), `operations.tsx` (chat e consumi AI), `AGENTS.md`, `roadmap.md`, memoria di progetto (obiettivo strategico).

## 4. Database
- `agent_runs`: agente, stato (`in corso`, `completata`, `non riuscita`, `annullata`, `scaduta`), chiave di deduplica, parent, costi, errori; indice unico sulle esecuzioni attive.
- `suppliers`, `product_opportunities` (fatti, economia, punteggi, classe, stato, alternative, scadenza dati), `opportunity_offers` (prezzo, valuta, MOQ, disponibilità, spedizione, tempi, citazione, `verified_at`), `channel_assessments` (stato ammesso/escluso/da verificare, compatibilità commerciale separata da disponibilità tecnica, fonte ufficiale e data).
- `research_sources.run_id` opzionale; `api_usage` con modello, token in ingresso e in uscita, chiamate fallite con costo.
- Funzioni atomiche `start_agent_run` e `reserve_ai_call` (blocco riga per concorrenza). Tutte lettura solo proprietario, scrittura solo server, con GRANT e RLS.

## 5. Flusso
1. Manager legge un riepilogo compatto dei risultati salvati.
2. Riuso automatico: tendenze/mercato entro 14 giorni; prezzi, offerte, disponibilità entro 48 ore per raccomandazioni operative; regole marketplace da fonti ufficiali datate, sempre da riverificare prima di operazioni future. I risultati storici restano visibili come scaduti.
3. Delega a uno o due agenti, max 3 query Exa complessive.
4. Estrazione dei fatti, verifica server, calcoli, classificazione.
5. Controllo arresto prima di ogni chiamata esterna e prima del salvataggio; richieste annullate con AbortController quando possibile; una chiamata già eseguita resta registrata come eseguita.
6. Manager confronta e propone, con alternative; selezione → scheda "Da approvare" + approvazione interna.

## 6. Multicanale
`SalesChannel`: modelli commerciali ammessi, vendita professionale, commissioni con base di calcolo specifica, costi fissi, requisiti venditore, ritardi di accredito, integrazione tecnica (`non disponibile` / `solo valutazione` / `collegata`), fonte e data. Catalogo: Shopify, Subito, Vinted, eBay, Amazon, negozio proprio, estendibile. Senza fonte ufficiale lo stato è "da verificare", mai "ammesso". Raccomandazione di uno o più canali per prodotto. Nessuna pubblicazione, sincronizzazione o collegamento account.

## 7. Punteggi e affidabilità
- Potenziale 0–100: margine (35), domanda e tendenza (20), concorrenza/saturazione (15), budget (10), logistica (10), rischio resi/conformità (10).
- Affidabilità 0–100: quota di fatti verificati, fonti indipendenti, recenza, verifica del fornitore. Soglie: 0–39 dati insufficienti, 40–69 da approfondire, 70–84 candidato valutabile, 85–100 affidabilità elevata. Sotto 70 mai "migliore opportunità".
- Criteri bloccanti (escluso o da approfondire, indipendentemente dal punteggio): margine negativo, fuori budget, fornitore non verificato, problemi di sicurezza/conformità, nessun canale compatibile, dati economici essenziali mancanti.
- Tre categorie: verificato, stima documentata (con fonte e metodo), mancante. Un fatto non verificato diventa mancante, non stima. La corrispondenza testuale non basta: conta anche il tipo di fonte.

## 8. Economia (`economics.ts`)
Prezzo, acquisto, spedizioni, commissioni canale sulla base corretta, commissioni pagamento, resi, costi operativi e fissi, IVA ipotetica con detraibilità degli acquisti distinta, capitale circolante e ritardo di accredito. Output: margine di contribuzione e %, prezzo di pareggio, scenario pessimista, compatibilità budget, risultato operativo stimato quando calcolabile. Margine di contribuzione ≠ utile netto; dato essenziale mancante → "non calcolabile".

## 9. Limiti e costi
- Exa invariato: 3 query/richiesta, 30/giorno, 5 €/mese globali.
- AI: max 4 chiamate per messaggio, 60/giorno e 300/mese per proprietario, limite globale lato server, token massimi per chiamata; riservate atomicamente.
- Pannello consumi separa: costi AI di esecuzione (chiamate e token, addebitati in crediti Lovable), costi Exa, budget commerciale. Il numero di chiamate non è presentato come tetto in euro. Nessun nuovo servizio a pagamento.

## 10. Sicurezza ed errori
RLS e isolamento, chiavi solo server, contenuti web come dati non affidabili, deduplica e salvataggi idempotenti, timeout, esecuzioni bloccate marcate scadute, nessun nuovo tentativo automatico a pagamento, ogni errore database controllato, recupero in chat dopo disconnessione. Vietati acquisti, pagamenti, pubblicazioni, contatti fornitori, impegni economici.

## 11. Rischi
Prezzi fornitori spesso non leggibili dagli estratti (molti dati mancanti); regole marketplace variabili; latenza; regressione della Ricerca di mercato; JSON unico per la futura collaborazione multiutente.

## 12. Test
Tutti i 37 test esistenti più: economia, affidabilità e soglie, criteri bloccanti, canali, verifica numeri/valuta/unità, coordinamento e profondità, riuso e scadenze, deduplica, quote AI ed Exa concorrenti, arresto a metà, timeout, errori database, approvazioni, isolamento. Build pulita. Una sola prova reale controllata (≤3 query Exa); nessun dato simulato per dichiararla riuscita.

## 13. Completamento
Opportunità reali salvate con fonti, fornitori, prezzi, margini, rischi, punteggi e canali visibili nell'interfaccia esistente; Manager delega, riusa, confronta; quote e arresto verificati; rapporto finale unico con i 10 punti richiesti, dichiarando ciò che non è verificato.

## 14. Crediti Lovable
Nessuna stima numerica affidabile disponibile; intervento circa 2–3 volte la Fase 2, eseguito con modifiche mirate e senza estetica o funzioni opzionali.
