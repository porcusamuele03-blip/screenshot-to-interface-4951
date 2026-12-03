# Fase 1 — AI Manager reale

## Obiettivo
Attivare il cervello AI senza modificare la struttura dell’app, il suo aspetto, il database o le regole di approvazione. L’interfaccia e le risposte restano in italiano.

## Implementazione
- Aggiungere una funzione server autenticata per il Manager, usando Lovable AI Gateway e il modello testuale predefinito. La chiave gestita resta esclusivamente sul server.
- Caricare nel contesto solo lo spazio aziendale del proprietario autenticato e la cronologia recente; bloccare la richiesta se lo spazio non esiste, l’arresto di emergenza è attivo o Ricerca di mercato è sospeso.
- Sostituire la risposta guidata a regole con una risposta reale del modello, mantenendo la cronologia esistente e salvando domanda e risposta solo dopo un esito positivo.
- Istruire il Manager a coordinare i sei agenti esistenti, ma attivare nella fase 1 soltanto il Manager e Ricerca di mercato. Gli altri agenti continuano a supportare attività manuali, senza esecuzione AI.
- Restituire un piano strutturato con: sintesi, informazioni verificate, ipotesi, informazioni mancanti, fasi della ricerca e coordinamento. Nessun passaggio deve affermare che una ricerca esterna è stata svolta.
- Mostrare sempre che non è collegata né consultata alcuna fonte esterna. Vietare al modello acquisti, spese pubblicitarie, pubblicazioni, pagamenti e altre azioni esterne; il Manager produce soltanto analisi e piani.
- Riutilizzare la chat e i pannelli attuali, aggiungendo soltanto stato di caricamento, messaggio di errore non tecnico, conservazione del testo non inviato e aggiornamento delle etichette che oggi dichiarano l’AI scollegata.
- Per proteggere l’uso del modello, la richiesta AI richiede accesso e uno spazio reale; la demo resta disponibile ma non importa dati né esegue chiamate.

## Verifiche
- Test unitari del contratto: risposta valida, distinzione tra verificato/ipotesi/sconosciuto, piano strutturato e assenza di azioni esterne.
- Test di errore del modello: messaggio sicuro, nessuna risposta inventata e nessuna perdita del testo nell’interfaccia.
- Test dei blocchi per arresto di emergenza, agente sospeso e spazio non disponibile.
- Test delle regole finanziarie e di routing già presenti.
- Prova nell’app con un account temporaneo: attivazione dello spazio, invio reale, ricarica della cronologia e comportamento in caso di errore.

## Dettagli tecnici
- Nuovo confine server con autenticazione del proprietario; nessuna modifica allo schema del database.
- SDK `@lovable.dev/ai-gateway`, tipi generati e risposta JSON con schema rigoroso.
- La risposta in streaming viene letta completamente sul server, senza timeout che interrompano la generazione.
- Nessun strumento web, ricerca online, integrazione esterna o chiamata privilegiata.
