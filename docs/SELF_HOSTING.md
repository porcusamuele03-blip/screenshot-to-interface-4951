# Eseguire AI Entrepreneur fuori da Lovable (GitHub + PC)

Il progetto oggi gira su Lovable (hosting, database Lovable Cloud, AI Gateway, connettore Exa).
Questa guida elenca cosa serve per eseguirlo altrove. **Nulla è stato migrato**: database e provider AI restano quelli attuali.

## Cosa dipende da Lovable e come sostituirlo

| Parte | Oggi | Fuori da Lovable |
| --- | --- | --- |
| Motore degli agenti | `src/features/agents` (`AgentRunner`, `RawModel`) | Nessuna modifica: dipende solo da `RawModel` |
| Provider AI | Lovable AI Gateway (`defaultModelCall`) | `AI_PROVIDER=openai-compatible` in `src/features/agents/provider.server.ts` |
| Chat libera del Manager | `requestManagerPlan` in `manager.server.ts` (Gateway) | Da riscrivere su `RawModel` prima di lasciare il Gateway |
| Ricerca web | Exa tramite connettore Lovable (`exaSearch` in `research.server.ts`) | Chiave Exa propria: sostituire l'URL e l'intestazione in `exaSearch` |
| Database e accesso | Lovable Cloud (Postgres + Auth compatibili Supabase) | Un progetto Supabase proprio, con le migrazioni in `drizzle/migrations` applicate in ordine |
| Worker periodico | Pianificazione oraria di Lovable Cloud → `POST /api/public/agent-worker` | Qualsiasi cron che chiami lo stesso indirizzo con `Authorization: Bearer <LOVABLE_CRON_SECRET>` |
| Hosting | Cloudflare Workers gestito da Lovable | `bun run build` e un proprio deploy Workers, oppure `bun run dev` in locale |

## Variabili d'ambiente

Browser (file `.env`):
- `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_PROJECT_ID`

Solo server (mai nel browser, mai nel repository):
- `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` — database e scritture privilegiate
- `LOVABLE_API_KEY` — AI Gateway e connettori (solo finché si resta su Lovable)
- `EXA_CONNECTION_KEY` — connettore Exa (solo su Lovable)
- `LOVABLE_CRON_SECRET` — segreto condiviso del worker periodico
- `AI_PROVIDER=openai-compatible`, `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL` — provider AI alternativo (il modello deve supportare risposte JSON con schema)

Su Lovable Cloud la chiave di servizio e la password del database non sono consultabili: per uscire serve un database nuovo, in cui esportare i dati.

## Passaggi su PC

1. Collegare il progetto a GitHub dalle impostazioni di Lovable e clonare il repository.
2. Installare [Bun](https://bun.sh), poi `bun install`.
3. Creare `.env` con le variabili sopra.
4. `bun run dev` per l'app in locale; `bunx vitest run` per i test (non richiedono rete né chiavi).
5. Per l'autonomia periodica, pianificare una chiamata oraria a `/api/public/agent-worker`.

## Limiti dichiarati

- Nessun marketplace è collegato: `src/features/channels/adapters.ts` definisce il contratto degli adattatori; pubblicazione, prezzi, ordini e sincronizzazione esistono solo dopo un'integrazione autorizzata.
- Le quote (AI ed Exa) e l'arresto di emergenza sono funzioni del database: vanno migrate insieme alle tabelle.
