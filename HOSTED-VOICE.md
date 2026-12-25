# Hosted outbound calls

The Next.js route under `/api/voice` receives Vobiz callbacks and a bidirectional WebSocket. Use a Vercel deployment with WebSocket support, a 300-second function limit and a stable HTTPS domain. This pilot allows one concurrent job and limits conversation time to 240 seconds. The separate SQLite gateway remains available for standalone installations.

## Setup

1. Apply the Supabase migrations in order, including [the voice jobs table](supabase/migrations/202612250001_voice_jobs.sql). The server needs Supabase service access. Keep the jobs table private. It contains contact details, call instructions, transcripts, reviews and billing records.
2. Set `CALLWINS_HOSTED_VOICE=true` on the hosting deployment. Set `TAALPOST_GATEWAY_PUBLIC_URL` to the public HTTPS origin and `TAALPOST_TELEPHONY_URL` to that origin followed by `/api/voice/jobs`. Other app instances using the same database and gateway can use the same URLs with the hosted route disabled.
3. Use the same private `TAALPOST_TELEPHONY_TOKEN` and `TAALPOST_LIVE_RECORD_KEY` across the app and gateway. Use separate, random values at least 32 characters long. Keep the record key stable to verify existing receipts and charges.
4. Configure `VOBIZ_AUTH_ID`, `VOBIZ_AUTH_TOKEN`, `VOBIZ_FROM_NUMBER`, `SARVAM_API_KEY`, `CARTESIA_API_KEY` and the Cartesia voice IDs in [.env.example](.env.example). Leave `TAALPOST_CALL_ACTIONS_URL` unset unless a matching follow-up service is available.
5. Set `TAALPOST_LIVE_OPERATOR_EMAILS` for verified operators who manage recipients. A separate verified Supabase account can be restricted by setting `CALLWINS_FIXED_TEST_OPERATOR_ID` to its UUID and `TAALPOST_LIVE_TEST_NUMBERS` to exactly one approved Indian number. Setting multiple seed numbers disables that account's dialing. Set `TAALPOST_ENABLE_LIVE_CALLS=true` only when ready, then redeploy.

## Verification

- Check `GET /api/voice/health` for HTTP 200 and unauthenticated `GET /api/voice/caller-ids` for HTTP 401. Health only checks configuration. Verify that the intended outbound line appears in Integrations.
- With permission to call and transcribe, open **Voice agents → Place live test call**. Confirm the destination and caller ID. Open **Conversations → Live calls** to check the final status, both speakers and any AI notes. Check **Billing & usage** for the reported carrier amount. Speech provider charges are separate.
- If a receipt is missing, check the existing conversation and carrier history first. Retrying a request with no previous reservation may place a call. Keep the original request ID. The gateway deduplicates jobs and never automatically redials.
- A signed job binding lets the server save the final result even when the browser closes. If a carrier charge arrives late or the database is unavailable during hangup, use **Refresh carrier status** on the existing conversation. This only reads the current job. Never share signed callback URLs or gateway tokens.
- To pause new dialing, disable `TAALPOST_ENABLE_LIVE_CALLS` and redeploy. Keep the hosted route available for in-flight callbacks. Lead intake and scheduled practice campaigns do not automatically dial real numbers.

## Instant Leads

For a manual callback, POST to the agent endpoint shown in **Settings → Lead intake API** from a trusted server. Supply the workspace's `X-Lead-Secret`, an `Idempotency-Key` unique to the submission, and a JSON body such as the one below. Reuse the key for all retries of the same submission.

```json
{"mode":"callback","permissionToCall":true,"name":"Example customer","phone":"+919999999999","source":"Website form"}
```

This saves an opted-in request in **Instant leads → Callbacks**. An operator can review an approved number, confirm the call, and return to its conversation. An opt-out blocks calling. Omitting the mode uses the existing practice workflow.

Automatic dialing is disabled by default. It requires a separate server-side `CALLWINS_LIVE_LEAD_TOKEN` of at least 32 characters and an exact `CALLWINS_LIVE_LEAD_ROUTE` in the form `workspace-owner-uuid/agent-uuid`. Only configure these after authorizing a paid live integration. The CRM must additionally send the token as `X-Callback-Token`, set `mode` to `live-callback`, and supply both `callNow` and `permissionToCall` as true for an immediate, consented call. Only verified operators and already approved recipients are eligible. Keep both credentials on the server. Each lead retains one call ID, including on duplicate delivery or lost responses. A queue response does not establish that the phone connected.
