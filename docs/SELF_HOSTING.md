# AI Entrepreneur fuori da Lovable — guida completa

Nessuna migrazione è stata eseguita: database, dominio e hosting restano su Lovable finché non decidi tu.
Questa guida descrive come portare il progetto su GitHub, sul tuo PC e su un hosting alternativo.

## 1. Codice
1. In Lovable collega GitHub dalle impostazioni del progetto: viene creato un repository con tutto il codice.
2. Sul PC: `git clone <repository>`, poi `bun install` (serve [Bun](https://bun.sh) ≥ 1.1; Node 20+ funziona con `npm install`).
3. `cp .env.example .env` e compila le variabili (sezioni seguenti). `.env.example` non contiene segreti.
4. `bun run dev` avvia l'app su http://localhost:8080. `bunx vitest run` esegue i test. `bun run build` produce la versione di produzione.

## 2. Database e accesso
L'app usa Postgres con Supabase (accesso utenti, regole di isolamento per proprietario, funzioni atomiche).
- **Opzione semplice**: un progetto Supabase tuo (piano gratuito) — crea il progetto e copia URL, chiave pubblica e chiave di servizio in `.env`.
- **Opzione locale**: Supabase self-hosted con Docker (`supabase start` dalla CLI ufficiale).

Schema riproducibile: tutte le modifiche sono in `drizzle/migrations/*.sql`, in ordine numerico (`0000` → ultima).
Applicale su un database vuoto con `psql "$DATABASE_URL" -f drizzle/migrations/0000_….sql` e così via, oppure con
`bunx drizzle-kit migrate` dopo aver indicato la connessione. Le funzioni `start_market_research`, `start_agent_research`,
`reserve_ai_call`, `claim_agent_task`, `consume_operation_approval` e `approve_operation` sono incluse nelle migrazioni.

Accesso: email e password funzionano con qualsiasi Supabase. Google va configurato con credenziali OAuth tue nel pannello
Supabase. «Accedi con Lovable» esiste solo su Lovable: fuori va rimosso il pulsante in `src/components/business/auth-dialog.tsx`.

## 3. Dati aziendali: esportazione e importazione
```
SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… bun scripts/workspace-data.ts export <owner_id> backup.json
SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… bun scripts/workspace-data.ts import backup.json <nuovo_owner_id>
```
Il tuo identificativo proprietario è mostrato in Automazioni → Collegamenti commerciali. Su Lovable Cloud la chiave di servizio
non è consultabile: l'esportazione da Lovable si fa dalla vista Cloud (esportazione delle tabelle) oppure con il pulsante di
esportazione dello spazio aziendale nelle Impostazioni dell'app; lo script serve tra database che controlli tu.
L'importazione richiede che il nuovo account esista già (registrati nell'app, poi usa il suo identificativo).

## 4. Modello AI
Un solo punto sceglie il provider: `src/features/agents/provider.server.ts`. Tutti gli agenti e la chat del Manager
dipendono soltanto dal contratto `RawModel`.
- Lovable: lascia `AI_PROVIDER` vuoto e imposta `LOVABLE_API_KEY`.
- Altro provider: `AI_PROVIDER=openai-compatible`, `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL`. Vale per OpenAI, OpenRouter,
  Ollama o LM Studio in locale (es. `AI_BASE_URL=http://localhost:11434/v1`). Il modello deve supportare l'output JSON strutturato.
Quote e arresto di emergenza restano identici: sono nel motore, non nel provider.

## 5. Ricerca web
`EXA_API_KEY` (chiave diretta di exa.ai) ha la precedenza; senza, si usa il connettore Lovable. Limiti invariati:
3 query per richiesta, 30 al giorno, 5 € al mese.

## 6. Worker periodico con cron indipendente
Il worker è la rotta `POST /api/public/agent-worker`, protetta dal segreto `LOVABLE_CRON_SECRET` (scegli tu un valore lungo e casuale).
Esempio con cron di sistema, ogni ora:
```
0 * * * * curl -fsS -X POST -H "Authorization: Bearer $LOVABLE_CRON_SECRET" https://tuo-dominio/api/public/agent-worker
```
Funziona allo stesso modo con GitHub Actions (`schedule`), cron-job.org o il pianificatore del tuo hosting.
Esegue al massimo un'attività per proprietario per chiamata e solo per chi ha attivato l'autonomia.

## 7. Collegamenti commerciali
- **Shopify**: crea un'app nella Dev Dashboard, permessi `write_products`, `read_orders`, `write_publications`, installala sul
  negozio (anche un negozio di sviluppo gratuito) e imposta `SHOPIFY_STORE_DOMAIN`, `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET`.
- **eBay**: account sviluppatore, chiavi dell'ambiente (sandbox per le prove), refresh token dell'account venditore, regole di
  vendita (spedizione, pagamento, reso), sede di magazzino e categoria: variabili `EBAY_*`.
- `COMMERCE_OWNER_ID`: il tuo identificativo proprietario. Senza, nessun account può usare le credenziali.

## 8. Hosting alternativo
La build predefinita produce un Worker per Cloudflare (`bun run build`, poi `wrangler deploy`). Per un server Node, un VPS o
Docker serve cambiare il target di build (Nitro supporta `node-server`): oggi il target è fissato dal pacchetto di
configurazione Lovable, quindi va sostituito `vite.config.ts` con la configurazione standard di TanStack Start.

## 9. Dipendenze residue da Lovable
| Dipendenza | Dove | Sostituzione |
| --- | --- | --- |
| `@lovable.dev/vite-tanstack-config` | `vite.config.ts` | Configurazione standard TanStack Start + Vite (impedimento per hosting non Cloudflare finché non sostituita) |
| `@lovable.dev/ai-gateway` | `research.server.ts` (provider predefinito) | Non usato con `AI_PROVIDER=openai-compatible`; il pacchetto resta installato |
| `@lovable.dev/cloud-auth-js`, `src/integrations/lovable` | pulsanti «Accedi con Google/Lovable» | Accesso Google nativo di Supabase; rimuovere «Accedi con Lovable» |
| Connettore Exa di Lovable | `exaSearch` | `EXA_API_KEY` |
| Pianificazione oraria gestita | worker | Cron indipendente (sezione 6) |
| File generati in `src/integrations/supabase` | client e controllo del cron | Funzionano con qualsiasi Supabase tramite `.env`; non vengono più rigenerati automaticamente |
| `src/lib/lovable-error-reporting.ts`, anteprima | diagnostica | Facoltativi: rimovibili senza effetti sull'app |
| Lovable Cloud (database, accesso) | dati | Supabase tuo + migrazioni (sezione 2) + esportazione dati (sezione 3) |

Non verificato dal vivo: l'installazione locale completa e l'importazione dei dati su un database esterno non sono state eseguite
in questo progetto; sono coperte da test automatici solo la selezione del provider AI e la chiave Exa diretta.
