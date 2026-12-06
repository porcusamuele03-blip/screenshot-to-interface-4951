# Fase 3 — Agente Prodotti e fornitori, struttura multicanale

## 1. Analisi dell'architettura attuale
- Spazio aziendale: un unico record per proprietario (`businesses.state`, JSON versionato con revisione) che contiene prodotti, attività, approvazioni, registro contabile, ordini, agenti, cronologia e conversazioni. Regole finanziarie pure in `model.ts` (`productFinancials`, `productScore`, `approvalAllowed`).
- Manager AI: `askManager` (funzione server autenticata) → `requestManagerPlan` con risposta JSON strutturata e limiti condivisi (`MANAGER_LIMITS`), blocco su arresto di emergenza e agente sospeso.
- Ricerca di mercato: il Manager delega (`normalizeDelegation`, max 3 query), `start_market_research` riserva le quote in modo atomico (3/richiesta, 30/giorno, 5 €/mese globali), Exa lato server, sintesi AI, validazione citazioni, salvataggio in `market_research`, `research_sources`, `api_usage` (lettura solo proprietario, scrittura solo server). Recupero dei rapporti in chat senza nuove chiamate.
- Limiti attuali: i prodotti sono schede manuali con un punteggio semplice; nessun concetto di fornitore, offerta, canale di vendita, regole fiscali o affidabilità del dato; nessun limite complessivo sui costi AI; l'arresto viene controllato solo all'avvio.

## 2. Architettura proposta
```text
Proprietario ──> Manager AI ──┬─> Ricerca di mercato (esistente)
                              └─> Prodotti e fornitori (nuovo)
                                     │ riusa rapporti salvati
                                     │ Exa (stesse quote)
                                     ▼
                     estrazione AI di FATTI citati (prezzi, MOQ, spedizioni…)
                                     ▼
              calcoli deterministici (margini, budget, punteggi, canali)
                                     ▼
                    opportunità salvate ──> confronto del Manager ──> proposta
                                                               (approvazione umana)
```
- Un unico "motore agenti" generico lato server (`agents/runner.server.ts`) che gestisce per ogni esecuzione: controllo arresto, quote, deduplica, timeout, registrazione costi. Ricerca di mercato viene spostata sopra lo stesso motore senza cambiarne il comportamento; Prodotti e fornitori è il secondo agente registrato. Gli altri quattro restano manuali ma possono essere registrati in futuro senza riscrivere nulla.
- L'AI estrae solo fatti con citazione; tutti i numeri derivati (margini, budget, punteggi) sono calcolati da codice.
- Deleghe: profondità massima 1 (solo Manager → agente), massimo 2 agenti per messaggio, nessun agente può delegare ad altri.

## 3. File da modificare / creare
- Nuovi: `src/features/agents/registry.ts` (definizioni agenti e capacità), `runner.server.ts` (ciclo di esecuzione comune), `src/features/business/sourcing.ts` (schemi, normalizzazione, prompt e limiti `SOURCING_LIMITS`), `sourcing.server.ts`, `src/features/business/economics.ts` (margini, fiscalità, resi, budget, punteggi), `src/features/channels/` (`types.ts`, `catalog.ts` con le schede di Shopify, Subito, Vinted, eBay, Amazon, negozio proprio), relativi test.
- Modificati: `manager.ts`/`manager.server.ts` (delega al nuovo agente, riuso risultati, confronto), `manager.functions.ts` (funzioni di lettura opportunità e consumo AI), `research.server.ts` (passaggio al motore comune, controllo arresto prima del salvataggio), `model.ts` (definizione agente "product" abilitabile, parametri commerciali in impostazioni con valori predefiniti: modello dropshipping, budget 100 €), `products.tsx` (sezione "Opportunità reali" nella pagina Ricerca prodotti esistente), `operations.tsx` (messaggio del nuovo agente in chat, pannello consumi con voce AI), `AGENTS.md`, `roadmap.md`.
- Nessuna modifica a grafica generale, autenticazione, cronologia o dati esistenti.

## 4. Modifiche al database
Nuove tabelle (lettura solo proprietario, scrittura solo server, come in Fase 2):
- `agent_runs`: ogni esecuzione di agente (agente, stato, richiesta, chiave di deduplica, parent run, costi, errori, orari). Indice unico sulle esecuzioni attive per proprietario+chiave.
- `suppliers`: fornitore (nome, URL, paese, tipo, segnali di affidabilità, fonte).
- `product_opportunities`: prodotto, categoria, modello commerciale, fatti estratti con citazioni, calcoli economici, punteggio potenziale, punteggio affidabilità dati, stato (`proposta`, `scartata`, `selezionata`), alternative, run di origine.
- `opportunity_offers`: offerta del fornitore per un'opportunità (prezzo, MOQ, disponibilità, spedizione, tempi, valuta, fonte e citazione).
- `channel_assessments`: valutazione per opportunità × canale (ammesso/escluso con motivo, commissioni, prezzo, margine).
- `research_sources` estesa con `run_id` opzionale per condividere le fonti tra agenti.
- Funzione `start_agent_run` (estende la logica di `start_market_research`): riserva quote Exa invariate + quota AI, verifica deduplica, profondità e arresto in un'unica transazione.
- `api_usage` riusata anche per l'AI con conteggio token.
Selezione/scarto delle opportunità e conversione in scheda prodotto passano dallo spazio aziendale esistente con revisione.

## 5. Flusso operativo degli agenti
1. Il proprietario scrive al Manager. Il Manager legge un riepilogo compatto di rapporti e opportunità già salvati (non il testo completo) e decide: rispondere, riusare, o delegare.
2. Se esiste un risultato recente (< 14 giorni) sulla stessa domanda, lo riusa senza nuove chiamate.
3. Delega a Ricerca di mercato (domanda, tendenze, concorrenza) e/o Prodotti e fornitori (prodotti, fornitori, offerte, prezzi concorrenti), al massimo 3 query Exa per richiesta in totale.
4. L'agente Prodotti estrae fatti citati; il server verifica le citazioni sul testo delle fonti; i fatti non verificati diventano stime o informazioni mancanti.
5. Il codice calcola costi, margini, compatibilità con budget, canali ammessi e punteggi.
6. Controllo arresto, poi salvataggio. Il Manager confronta le opportunità e propone le migliori, con alternative se nessuna è conveniente.
7. Il proprietario può selezionare un'opportunità: viene creata una scheda "Da approvare" e un'approvazione interna; nessuna azione esterna.

## 6. Struttura futura multicanale
- Interfaccia `SalesChannel`: identificativo, modelli commerciali ammessi (dropshipping, rivendita, usato privato), vendita professionale ammessa, struttura commissioni, costi fissi, requisiti venditore (P.IVA, account business), disponibilità API, stato integrazione (`non disponibile`, `solo valutazione`, `collegato`) e fonte della regola con data di verifica.
- Catalogo iniziale solo per valutazione, con regole da verificare tramite fonti ufficiali al primo utilizzo: per esempio Vinted e Subito privato verranno esclusi per il dropshipping professionale se le condizioni lo vietano; Amazon e eBay con requisiti venditore e politiche di dropshipping specifiche.
- Valutazione per canale con funzione deterministica; lo stesso prodotto può essere valutato su più canali.
- In futuro un modulo per canale (adattatore) aggiunge pubblicazione e sincronizzazione, sempre dietro approvazione.

## 7. Metodo di valutazione dei prodotti
Due punteggi separati, 0–100, ognuno con motivazioni:
- Potenziale commerciale: margine di contribuzione % (35), domanda e tendenza (20), concorrenza/saturazione (15), compatibilità budget (10), logistica e tempi (10), rischio resi/regolamentare (10).
- Affidabilità dei dati: quota di fatti verificati, numero e indipendenza delle fonti, recenza, affidabilità del fornitore.
Un'opportunità con affidabilità < 40 non può essere proposta come "migliore", solo come "da approfondire". Il vecchio `productScore` resta per le schede manuali.

## 8. Metodo di calcolo dei margini
Funzioni pure in `economics.ts`, con ogni voce marcata come verificata, stimata o mancante:
- Prezzo netto = prezzo di vendita IVA inclusa / (1 + aliquota IVA; 22% predefinita, modificabile).
- Costo unitario = acquisto + spedizione al cliente + commissione canale (% + fissa) + commissione pagamento + accantonamento resi (tasso × costo reso) + altri costi operativi.
- Margine di contribuzione e % su prezzo netto; prezzo di pareggio; margine nel caso peggiore con le stime più pessimistiche.
- Compatibilità budget: costo di campioni/MOQ ≤ budget operativo disponibile (100 €, pubblicità esclusa).
- Se manca un dato essenziale il margine è "non calcolabile" invece di essere stimato dal modello.
Imposte sul reddito non calcolate: segnalate come limite.

## 9. Fonti e affidabilità dei dati
- Ogni fatto numerico richiede URL, citazione testuale trovata nell'estratto, data di consultazione e, se disponibile, di pubblicazione.
- Il server confronta il numero citato con quello estratto; se non coincidono il fatto viene declassato.
- Fonti più vecchie di 12 mesi per prezzi o disponibilità segnalate come datate.
- Contenuti web trattati come dati: delimitati, mai eseguiti come istruzioni; i fornitori non vengono mai contattati.

## 10. Limiti e costi di esecuzione
- Exa invariato: 3 query/richiesta, 30/giorno, 5 €/mese globali (circa 0,007 $ a query, già misurato).
- Nuovi limiti AI lato server: massimo 4 chiamate modello per messaggio del proprietario, 60 al giorno per proprietario, token massimi per chiamata; tetto mensile configurabile in impostazioni (predefinito proposto: 300 chiamate/mese).
- Costi AI registrati come chiamate e token; mostrati separati dal budget commerciale. Il costo in euro dell'AI non è disponibile in tempo reale perché viene addebitato in crediti Lovable.
- Stima per una richiesta completa: 3 query Exa (~0,02 €) + 3–4 chiamate AI.

## 11. Sicurezza e gestione degli errori
- Isolamento per proprietario con RLS, scritture solo dal server, chiavi solo lato server.
- Arresto di emergenza verificato prima di ogni chiamata Exa, prima di ogni chiamata AI e prima di ogni salvataggio; un'esecuzione interrotta viene segnata "annullata" senza salvare risultati parziali come completi.
- Deduplica e un'esecuzione attiva per agente per proprietario; esecuzioni bloccate oltre 5 minuti marcate come scadute.
- Timeout per chiamata, nessun nuovo tentativo automatico a pagamento, ogni errore database controllato e registrato.
- Recupero in chat dei risultati completati dopo disconnessione, come in Fase 2.
- Nessun acquisto, pagamento, pubblicazione o contatto con fornitori; nessun nuovo servizio a pagamento.

## 12. Rischi tecnici
- Molti siti fornitori mostrano prezzi solo dopo l'accesso o tramite JavaScript: molte offerte risulteranno "dato mancante".
- Le regole dei marketplace cambiano: vanno verificate con fonti datate.
- Tempi di risposta lunghi (estrazione + sintesi): mitigati con salvataggio intermedio e recupero.
- Lo spostamento di Ricerca di mercato sul motore comune richiede test di non regressione.
- Lo spazio aziendale in un unico JSON resta un limite per la collaborazione multiutente futura.

## 13. Test previsti
- Unitari: calcoli dei margini (IVA, commissioni, resi, dati mancanti), compatibilità budget, entrambi i punteggi, esclusione canali per modello commerciale, normalizzazione e tagli dell'output AI, validazione citazioni numeriche.
- Server con chiamate simulate: delega a due agenti, riuso risultati, deduplica, limite di profondità, quote AI ed Exa, arresto attivato a metà esecuzione, timeout, errori di salvataggio.
- Non regressione: tutti i 37 test esistenti.
- Una sola prova reale controllata con account di prova temporaneo (circa 3 query Exa), poi verifica nella pagina Ricerca prodotti e in chat.

## 14. Criteri di completamento
- L'agente Prodotti e fornitori trova opportunità con fonti reali, verificate o dichiarate mancanti, salvate nello spazio del proprietario.
- Margini e punteggi calcolati da codice e visibili con motivazioni.
- Il Manager delega, riusa e confronta, proponendo alternative.
- Canali valutati e esclusi con motivo; nessuna integrazione commerciale attiva.
- Arresto, quote, isolamento e approvazioni verificati da test; tutti i test superati; build senza errori.

## 15. Stima indicativa dei crediti Lovable
Non posso indicare un numero preciso di crediti. In proporzione è un intervento circa 2–3 volte quello della Fase 2, consigliato in tre blocchi verificabili: (a) database, motore comune e calcoli; (b) agente e Manager; (c) interfaccia e prova reale.

## Idee opzionali (non incluse)
- Ricerche periodiche automatiche e monitoraggio prezzi (predisposte tramite `agent_runs`, non attivate).
- Lettura completa delle pagine fornitore con un servizio aggiuntivo a pagamento, solo con autorizzazione.
