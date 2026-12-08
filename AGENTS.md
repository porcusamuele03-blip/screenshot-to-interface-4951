<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Application architecture
- Keep versioned business domain records and pure financial rules in `src/features/business/model.ts`; presentation must derive metrics from records rather than hardcoded statistics.
- The public application opens a session-only demo; signed-in owners explicitly create or load a separate empty Cloud workspace so demonstration records never become real data.
- Persist the MVP as an owner-scoped business aggregate with revision-checked authenticated server functions; RLS isolates owners and revision checks prevent silent cross-tab overwrites. Split domain records into normalized tables before adding multi-user collaboration or integrations.
- All six agents run server-side through the common engine; they analyse, prepare and propose only. No AI response may execute spending or external actions.
- Each content route owns its metadata; reusable business views live outside route files so navigation stays typed and leaf routes remain independently addressable.
- Market Research web search runs only server-side through the Exa connector; quotas (3 queries/request, 30/day, €5/month global) are reserved atomically by `start_market_research` before any call, and research tables are owner-read-only with writes via the server client so users cannot forge results or usage.
- Web page content is untrusted data: a "verificato" finding must quote text found in a cited source excerpt, otherwise the server downgrades it; queries are stripped of workspace-confidential data before leaving the server.
- Manager and delegation output limits live in one shared config (`MANAGER_LIMITS`, `DELEGATION_LIMITS`, `REPORT_LIMITS`) used by both prompts and server normalization; oversize output is trimmed with a logged reason, never silently rejected.
- Completed research reports are recoverable into chat from saved rows only (`getCompletedResearch` + `missingResearch` dedupe by researchId or question), never by re-running AI or Exa.
- Every database write in research code checks its error: report/source writes abort the result, usage-log and failure writes log precisely without hiding a real result.
- Agents run through the common engine (`src/features/agents`): `AgentRunner` reserves every AI call atomically (`reserve_ai_call`; 4/message, 60/day, 300/month, global cap) and re-reads the emergency stop before each external call and save; only the Manager delegates (≤2 agents, depth 1), so new agents are added via `AGENT_REGISTRY` without new quota or stop code.
- `market_research` is the run table for every web agent (`agent`, `parent_id` = one owner message); recovery groups runs by parent so a message's reports return to chat once.
- Product facts count as verified only when quote, number, currency and unit match the cited excerpt; unverified facts become missing, never estimates. Margins, scores, blockers and channel status are computed in `economics.ts`, `reliability.ts` and `src/features/channels`, never by the model.
- Marketplace rules live in `src/features/channels/catalog.ts` with official source and check date; a channel without an official rule is "da verificare", never "ammesso", and commercial compatibility stays separate from technical integration status.
- The commercial process lives in `src/features/commerce`: pure planning, limits and prompts in `pipeline.ts`, execution in `pipeline.server.ts`. One execution claims one `agent_tasks` row atomically (`claim_agent_task`), so quotas apply per execution and interrupted work resumes from saved results instead of repeating AI calls.
- External operations (purchase, listing, public price, campaign, communication, refund) need an `operation_approvals` row whose hash matches the exact payload; `consume_operation_approval` spends it once, server-side, right before the operation. Why: an approval must never authorise a different or repeated operation.
- Budget facts come from `treasury.ts`: the declared budget is a ceiling, only ledger records are liquidity. Listing approval requires a "sostenibile" verdict.
- Marketplace adapters implement `ChannelAdapter` (`channels/adapters.ts`); real ones (`shopify.server.ts`, `ebay.server.ts`) are built only in `connect.server.ts` from server env and only for `COMMERCE_OWNER_ID`. A missing method means "non collegato" and nothing is simulated — manual export is the fallback.
- Every external listing has one `channel_listings` row per approval and an idempotency key; `publish(d, key)` must find what an earlier attempt created before creating. An error after the approval is spent marks the row "da riconciliare" and is never retried blindly or refunded.
- `publicationGate` runs right before any external listing (channel rule or owner confirmation, prices under 48h, "sostenibile", price above break-even); owner approvals go through the atomic `approve_operation` so concurrent spending cannot exceed real liquidity.
- Ledger types: `capital` and `withdrawal` change liquidity only; revenue, costs and profit never include them (`treasury.ts`, mirrored in `approve_operation`).
- Owner-entered economic data is status "manuale" (`business/manual.ts`): it makes economics calculable, never raises reliability, never overrides verified fees.
- Autonomous research is a queue task (`ricerca_autonoma`) planned by pure rules in `commerce/autonomy.ts` and executed through `handleOwnerMessage`; it never selects an opportunity or starts a workflow.
- Exports escape HTML and neutralise spreadsheet formulas (`csvCell`, `listingHtml`); web or model text never reaches a file or marketplace unescaped.
- The model provider is chosen only in `agents/provider.server.ts`; agents and the Manager chat depend on `RawModel`, never on a vendor SDK. Exa uses `EXA_API_KEY` when set, else the Lovable connector. Self-hosting notes: `docs/SELF_HOSTING.md`, `.env.example`.
- Periodic autonomy is the cron route `/api/public/agent-worker`: at most one task per owner per tick, only for owners with `settings.autonomy` on (default off).
