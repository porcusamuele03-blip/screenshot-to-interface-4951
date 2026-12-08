# AI Entrepreneur MVP
- [x] Italian application shell and dashboard with clearly labeled demo records
- [x] Cloud-backed owner workspace, sign-in and isolation; private save/reload verified as a temporary test user
- [x] Rules-based Manager interface, six configurable agents, products and financial calculations; LLM execution intentionally inactive
- [x] Controlled manual tasks, approvals, emergency stop and editable activity history
- [x] Internal orders foundation, reports, settings and honest integration status
- [x] Nine tests passed and all pages checked on desktop; mobile navigation and forms verified

## Phase 1 — real AI Manager
- [x] Add an authenticated server-side LLM request through Lovable AI Gateway, with no browser secrets.
- [x] Replace guided mock responses while preserving Italian conversations and workspace history.
- [x] Coordinate the six agents with only AI Manager and Market Research AI-enabled.
- [x] Produce structured research plans separating verified facts, assumptions and unknowns; no external research claims or actions.
- [x] Preserve approvals and emergency stop; add loading, safe failures and success/failure tests.
- [x] Verify the real signed-in flow and report configuration still required.

## Phase 2 — real market research
- [x] Exa web search via server, Manager delegation, cited sources with dates and limits
- [x] Server-side quotas (3/request, 30/day, €5/month), usage panel, owner isolation, no simulated results
- [x] 29 tests passed; real search verified with temporary accounts

## Phase 3 — products, suppliers, multichannel
- [x] Common agent engine, AI quotas, live emergency stop, new tables (suppliers, opportunities, offers, channels)
- [x] Products and suppliers agent with Exa, verified facts, deterministic margins, two scores, blockers, channel catalog
- [x] Manager coordination (≤2 agents, ≤3 queries), reuse of saved results, comparison, recovery
- [x] Opportunities on Ricerca prodotti, AI usage panel, internal approvals; 64 tests; one real run verified

## Next stages, outside this first MVP
- Normalize domain tables and introduce protected team roles and immutable audit records before multi-user operations.
- Connect Shopify, n8n, advertising, communications and payment providers separately, preserving human approvals.

## Macrofase 4–5 — motore commerciale e autonomia
- [x] A: Marketing, Vendite, Finanza e Assistenza eseguibili sul motore comune
- [x] B: processo commerciale persistente e riprendibile
- [x] C: coda attività, pianificazione del Manager, worker orario (autonomia spenta di default)
- [x] D: adattatori di canale ed esportazione inserzioni
- [x] E: approvazioni vincolanti lato server e posizione di budget
- [x] F: provider AI separato e guida `docs/SELF_HOSTING.md`
- [x] G: 83 test, prova reale unica su dati salvati (3 chiamate AI, 0 Exa)
- [ ] Worker orario attivo solo dopo la pubblicazione del sito (decisione del proprietario)
- [ ] Nessun marketplace collegato: servono integrazioni autorizzate; commissioni Shopify/Subito ancora da verificare
- [ ] La chat libera del Manager usa ancora direttamente il Gateway (da portare su RawModel prima di lasciare Lovable)
