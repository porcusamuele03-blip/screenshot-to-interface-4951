# Fase 2 — Ricerca di mercato reale

## Obiettivo
Rendere operativo l'agente Ricerca di mercato: ricerche web reali, fonti verificabili, risultati salvati nello spazio del proprietario. Interfaccia, accesso, approvazioni, arresto di emergenza e dati esistenti restano invariati. Tutto in italiano.

## 1. Architettura proposta
```text
Chat Manager (UI esistente)
   │  domanda
   ▼
askManager (server, autenticato)
   │  controlli: spazio reale, arresto, agente market attivo, limiti d'uso
   ▼
Manager AI (Gateway) ── decide se delegare ──► piano di ricerca (max 3 query)
   ▼
runMarketResearch (solo server)
   │  ricerca web reale → estratti delle pagine (dati non attendibili)
   ▼
Agente market (Gateway) ── sintesi con citazioni obbligatorie
   ▼
Validazione server: ogni dato "verificato" deve citare un URL realmente restituito
   ▼
Salvataggio: rapporto + fonti + consumo nel database del proprietario
   ▼
Risposta in chat + pannello "Ricerche" (riuso dei pannelli esistenti)
```
- Il Manager delega con una chiamata strutturata (nessuno strumento libero): produce query e obiettivo; il server esegue la ricerca, non il modello.
- Nessun link viene visitato al di fuori delle query approvate dal server; nessuna azione esterna oltre alla lettura.
- Gli altri cinque agenti restano senza esecuzione autonoma.

## 2. Provider di ricerca web
- Scelta consigliata: **Exa** (connettore disponibile). Una sola chiamata restituisce risultati, URL, date di pubblicazione ed estratti pertinenti; costo per richiesta basso e riportato nella risposta stessa, utile per il monitoraggio.
- Alternativa 1: **Firecrawl** — ottimo per leggere a fondo pagine specifiche (prezzi di un concorrente); più costoso per ricerche ampie. Possibile aggiunta futura per approfondimenti.
- Alternativa 2: **Perplexity** — risposte già sintetizzate, ma meno controllo sulle fonti grezze e sulla verifica delle citazioni.
- Nessuna chiave inserita nell'app: il collegamento avviene tramite connettore, le credenziali restano sul server.

## Requisiti aggiuntivi approvati
- Massimo 3 query per richiesta e 30 query al giorno per proprietario, controllati sul server prima di ogni chiamata.
- Tetto Exa di 5 € al mese: prima di ogni chiamata il server somma il costo reale registrato nel mese più il costo massimo della chiamata; se supera 5 €, la ricerca viene rifiutata. Nessuna chiamata oltre il tetto, quindi nessun addebito oltre il limite autorizzato.
- Supporto dal contenuto: ogni affermazione "verificata" deve includere una citazione testuale breve; il server controlla che la citazione compaia davvero nell'estratto restituito da quella fonte. Se non compare, l'affermazione viene declassata a ipotesi o scartata.
- Recenza e affidabilità: query con indicazione "recente", data di pubblicazione mostrata, fonti senza data o vecchie segnalate nei limiti; preferenza per fonti istituzionali, stampa e siti ufficiali.
- Riservatezza: le query vengono generate solo dalla domanda dell'utente; il server rimuove nome azienda, prezzi interni, costi, fornitori, budget e dati clienti prima dell'invio a Exa. Il contesto aziendale resta solo nel modello AI interno.
- Errori: timeout per ogni chiamata, nessun nuovo tentativo automatico a pagamento, blocco delle richieste duplicate (una ricerca in corso per proprietario e stessa domanda entro pochi secondi rifiutata).
- Pannello consumo: query del giorno, spesa Exa del mese su 5 €, numero di richieste AI.

## 3. Costi effettivi
- Exa, listino ufficiale: ricerca "auto" 7 USD ogni 1.000 richieste (0,007 USD a query, fino a 10 risultati), "lite" 4 USD ogni 1.000. Con 3 query per richiesta ≈ 0,021 USD; con 30 query al giorno ≈ 0,21 USD/giorno, circa 6,3 USD al mese: il tetto di 5 € interverrà prima e fermerà le ricerche.
- Exa offre 10 USD di crediti gratuiti al mese collegando un proprio account; con il connettore gestito da Lovable il costo viene scalato dai crediti Lovable. La modalità viene scelta al collegamento e mostrata nel rapporto finale.
- Ogni risposta Exa riporta il costo effettivo (campo costo in dollari), che viene registrato e convertito in euro con un tasso prudente fisso.
- Gateway AI: 2 chiamate al modello per ricerca, addebitate in crediti Lovable in base ai token; non esiste un prezzo fisso per chiamata. Registrerò il consumo dei token per ogni richiesta e lo mostrerò nel pannello.

## 4. Modifiche al database
- Nuova tabella **ricerche di mercato**: proprietario, spazio, domanda, query eseguite, stato (completata/fallita), rapporto strutturato, data.
- Nuova tabella **fonti**: ricerca collegata, URL, titolo, data di pubblicazione (se nota), data di consultazione, estratto.
- Nuova tabella **consumo API**: proprietario, provider, tipo di chiamata, costo dichiarato dal provider, esito, data. Usata per i limiti.
- Accesso: ogni proprietario vede solo le proprie righe; scrittura solo dal server. Nessuna modifica allo spazio aziendale esistente, salvo un riferimento all'ultima ricerca nella cronologia chat.

## 5. Misure di sicurezza
- Funzioni server autenticate; spazio caricato solo per il proprietario.
- Blocco preventivo se: arresto di emergenza attivo, agente market sospeso, spazio demo/assente, limite superato.
- Limiti lato server: 3 query per richiesta, 30 query al giorno, 5 € al mese su Exa, una ricerca alla volta per proprietario. Superato il limite: messaggio chiaro, nessuna chiamata.
- Contenuti web trattati come dati: racchiusi in blocchi delimitati, istruzioni del sistema che vietano di eseguire indicazioni presenti nelle pagine, estratti troncati, nessun link seguito automaticamente.
- Classificazione: **verificato** = affermazione con citazione di un URL realmente restituito dal provider (controllata dal server; citazioni inventate vengono scartate); **stima** = valore derivato da fonti con calcolo dichiarato; **ipotesi** = ragionamento senza fonte.
- Ogni rapporto riporta fonti, URL, data di consultazione e limiti (copertura, data delle fonti, lingua, assenza di dati).
- In caso di errore del provider o del modello: nessun risultato simulato, ricerca registrata come fallita, testo dell'utente conservato.
- Nessun acquisto, pagamento, pubblicazione o comunicazione: il codice non contiene alcuna chiamata di scrittura verso servizi esterni.

## 6. Test necessari
- Unitari: tetto di 5 €, 30 query/giorno, rimozione dei dati riservati dalle query, citazioni non presenti nel testo della fonte, richieste duplicate e timeout; limiti d'uso (sotto/oltre soglia), blocchi per arresto, agente sospeso e demo; scarto delle citazioni non presenti tra i risultati; classificazione verificato/stima/ipotesi.
- Sicurezza: pagina con istruzioni malevole simulate che non alterano il comportamento né il formato.
- Errori: provider non disponibile, crediti esauriti, risposta del modello non valida → nessun risultato salvato come riuscito.
- Isolamento: un secondo account di prova non vede ricerche, fonti né consumi del primo.
- Reali, con account di prova temporaneo: una ricerca vera (es. domanda e prezzi di un prodotto), controllo che gli URL esistano, salvataggio e ricarica, registrazione del costo, superamento del limite.
- Regressione: tutti i 16 test esistenti.

## Dettagli tecnici
- Collegamento Exa tramite connettore; chiamate dal server via gateway dei connettori.
- Nuovo modulo server per la ricerca e il conteggio dei consumi; `askManager` esteso con la delega.
- Migrazione con tre tabelle, permessi e regole di accesso per proprietario.
- Nessuna funzione esposta pubblicamente.
