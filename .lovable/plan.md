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

## 3. Costi stimati (indicativi, da confermare sul listino del provider al collegamento)
- Exa ricerca con estratti: circa 0,005–0,01 USD per query. Con 3 query per ricerca ≈ 0,02–0,03 USD.
- Modello AI (Manager + sintesi): 2 chiamate per ricerca, consumate in crediti Lovable AI; ordine di pochi centesimi per ricerca.
- Totale stimato: circa 0,03–0,08 USD per ricerca completa. Con il limite proposto di 20 ricerche al giorno: massimo ≈ 1,5 USD/giorno per proprietario.
- Il costo reale di ogni chiamata viene registrato, non stimato.

## 4. Modifiche al database
- Nuova tabella **ricerche di mercato**: proprietario, spazio, domanda, query eseguite, stato (completata/fallita), rapporto strutturato, data.
- Nuova tabella **fonti**: ricerca collegata, URL, titolo, data di pubblicazione (se nota), data di consultazione, estratto.
- Nuova tabella **consumo API**: proprietario, provider, tipo di chiamata, costo dichiarato dal provider, esito, data. Usata per i limiti.
- Accesso: ogni proprietario vede solo le proprie righe; scrittura solo dal server. Nessuna modifica allo spazio aziendale esistente, salvo un riferimento all'ultima ricerca nella cronologia chat.

## 5. Misure di sicurezza
- Funzioni server autenticate; spazio caricato solo per il proprietario.
- Blocco preventivo se: arresto di emergenza attivo, agente market sospeso, spazio demo/assente, limite superato.
- Limiti lato server: max 3 query per ricerca, 20 ricerche al giorno e 200 al mese per proprietario (valori modificabili), una ricerca alla volta per proprietario. Superato il limite: messaggio chiaro, nessuna chiamata.
- Contenuti web trattati come dati: racchiusi in blocchi delimitati, istruzioni del sistema che vietano di eseguire indicazioni presenti nelle pagine, estratti troncati, nessun link seguito automaticamente.
- Classificazione: **verificato** = affermazione con citazione di un URL realmente restituito dal provider (controllata dal server; citazioni inventate vengono scartate); **stima** = valore derivato da fonti con calcolo dichiarato; **ipotesi** = ragionamento senza fonte.
- Ogni rapporto riporta fonti, URL, data di consultazione e limiti (copertura, data delle fonti, lingua, assenza di dati).
- In caso di errore del provider o del modello: nessun risultato simulato, ricerca registrata come fallita, testo dell'utente conservato.
- Nessun acquisto, pagamento, pubblicazione o comunicazione: il codice non contiene alcuna chiamata di scrittura verso servizi esterni.

## 6. Test necessari
- Unitari: limiti d'uso (sotto/oltre soglia), blocchi per arresto, agente sospeso e demo; scarto delle citazioni non presenti tra i risultati; classificazione verificato/stima/ipotesi.
- Sicurezza: pagina con istruzioni malevole simulate che non alterano il comportamento né il formato.
- Errori: provider non disponibile, crediti esauriti, risposta del modello non valida → nessun risultato salvato come riuscito.
- Reali, con account di prova temporaneo: una ricerca vera (es. domanda e prezzi di un prodotto), controllo che gli URL esistano, salvataggio e ricarica, registrazione del costo, superamento del limite.
- Regressione: tutti i 16 test esistenti.

## Dettagli tecnici
- Collegamento Exa tramite connettore; chiamate dal server via gateway dei connettori.
- Nuovo modulo server per la ricerca e il conteggio dei consumi; `askManager` esteso con la delega.
- Migrazione con tre tabelle, permessi e regole di accesso per proprietario.
- Nessuna funzione esposta pubblicamente.
