# Hosted outbound calls

The Next.js route under `/api/voice` receives Vobiz callbacks and a bidirectional WebSocket. Use a Vercel deployment with WebSocket support, a 300-second function limit and a stable HTTPS domain. This pilot allows one concurrent job and limits conversation time to 240 seconds. The separate SQLite gateway remains available for standalone installations.

## Setup

1. Apply the Supabase migrations in order, including [the voice jobs table](supabase/migrations/202612250001_voice_jobs.sql). The server needs Supabase service access. Keep the jobs table private. It contains contact details, call instructions, transcripts, reviews and billing records.
2. Set `CALLWINS_HOSTED_VOICE=true` on the hosting deployment. Set `TAALPOST_GATEWAY_PUBLIC_URL` to the public HTTPS origin and `TAALPOST_TELEPHONY_URL` to that origin followed by `/api/voice/jobs`. Other app instances using the same database and gateway can use the same URLs with the hosted route disabled.
3. Use the same private `TAALPOST_TELEPHONY_TOKEN` and `TAALPOST_LIVE_RECORD_KEY` across the app and gateway. Use separate, random values at least 32 characters long. Keep the record key stable to verify existing receipts and charges.
4. Configure `VOBIZ_AUTH_ID`, `VOBIZ_AUTH_TOKEN`, `VOBIZ_FROM_NUMBER`, `SARVAM_API_KEY`, `CARTESIA_API_KEY` and the Cartesia voice IDs in [.env.example](.env.example). Leave `TAALPOST_CALL_ACTIONS_URL` unset unless a matching follow-up service is available.
5. Set `TAALPOST_LIVE_OPERATOR_EMAILS` for verified operators who manage recipients. A separate verified Supabase account can be restricted by setting `CALLWINS_FIXED_TEST_OPERATOR_ID` to its UUID and `TAALPOST_LIVE_TEST_NUMBERS` to exactly one approved Indian number. Setting multiple seed numbers disables that account's dialing. Set `TAALPOST_ENABLE_LIVE_CALLS=true` only when ready, then redeploy.

## Verification

Apply the [media startup migration](supabase/migrations/202612260001_media_start.sql) before enabling this version. A WebSocket upgrade alone does not claim the call. The gateway checks the carrier ID and 8 kHz μ-law format on the start frame, then claims the stream using the job revision. It buffers at most 256 frames or 192 KiB while that write completes.

The hosted answer enables one [Vobiz stream reconnect](https://www.vobiz.ai/docs/xml/stream). If the original stream remains unclaimed after 4.5 seconds, a watchdog can request one fresh XML response on the same answered call UUID. It cannot originate another phone call. An unanswered redirect can yield to a late original start after 8 seconds. Acknowledged audio, handoffs and ended calls are excluded. No audio stream is marked successful solely because the call was answered.

With voice metrics enabled, compare the carrier status callbacks and the socket events under `callwins.media`. Look for `socket_open`, `start_received` and `started`, then the first voice frame and playback. A `restart_requested` event indicates that no valid claim was recorded at the deadline. Never copy signed URLs or raw callback payloads into logs.

- Check `GET /api/voice/health` for HTTP 200 and unauthenticated `GET /api/voice/caller-ids` for HTTP 401. Health only checks configuration. Verify that the intended outbound line appears in Integrations.
- With permission to call and transcribe, open **Voice agents → Place live test call**. Confirm the destination and caller ID. Open **Conversations → Live calls** to check the final status, both speakers and any AI notes. Check **Billing & usage** for the reported carrier amount. Speech provider charges are separate.
- If a receipt is missing, check the existing conversation and carrier history first. Retrying a request with no previous reservation may place a call. Keep the original request ID. The gateway deduplicates jobs and never automatically redials.
- A signed job binding lets the server save the final result even when the browser closes. If a carrier charge arrives late or the database is unavailable during hangup, use **Refresh carrier status** on the existing conversation. This only reads the current job. Never share signed callback URLs or gateway tokens.
- To pause new dialing, disable `TAALPOST_ENABLE_LIVE_CALLS` and redeploy. Keep the hosted route available for in-flight callbacks. Lead intake and scheduled practice campaigns do not automatically dial real numbers.

## Product questions on outbound calls

Set **Spoken assistant name** to the public name callers should hear, in the spelling the voice should pronounce. This travels with the saved product profile in both single calls and campaigns. The workspace agent label can contain internal notes, so it stays private. A blank spoken name uses the product's AI identity. Existing call records retain their original profile.

### How a caller turn is handled

1. Keep the recognized words in the transcript. Check refusals in both the original and the question after a language directive. Change recognition only on a supported switch. An explicit request for the current language still gets an acknowledgment. If the turn includes a question, answer it in the requested language.
2. Handle conversation controls such as a name request, a line check or a repeat separately from product details. Keep prior substantive questions and answers for follow-ups. A carrier playback acknowledgment is required before an answer enters the heard history.
3. Use a saved answer for clear factual requests. On an ambiguous turn, the selector can return a product topic, a conversational intent or a request for clarification. Render conversational replies locally and ignore names or scripts proposed by the caller or the model. For other languages, the selector can translate a selected fact. The browser rehearsal uses local responses only.
4. Preserve short backchannels while speech plays. Telugu product calls use a 650 ms end-of-speech silence setting, then wait briefly for a continuation after a fragment or thank-you. Never authorize a follow-up action from the model's selected topic.

Before publishing voice changes, run `npm test`. The offline fixtures in `tests/backend-voice-replay.test.ts` exercise the gateway, playback, repeated requests, language changes, opt-outs and name interruptions during an MCQ follow-up. Keep future examples free of personal caller details. The rehearsal does not measure carrier or microphone quality.

Use the four optional MCQ answer topics for the mode, phone and browser availability, desktop steps and minute usage. Keep device limits in the MCQ answers. Test a sequence such as “Can I use MCQ mode?”, “On a phone?” and “What about Mac?” before saving. A general list of features does not set the caller’s topic. A standalone thank-you gets a short pause in case the caller continues, then one goodbye and hangup after playback. **Reset chat** starts a new rehearsal after a sign-off.

For Telugu, English and Hindi, use **Reason for calling** for one short sentence in the answer language (up to 120 characters). Check the opening shown below the field. The agent identifies itself as AI and asks permission to continue. A brief “హలో” during the opening can pass without cancelling playback. After the opening, a standalone “హలో” checks the line and “చెప్పండి” invites the overview. The agent waits briefly after a fragment like “ఆ” to hear the rest of the sentence. In **Try a question without calling**, test the wording and follow-ups. Audio timing and interruptions need a media test.

In **Voice agents → Edit**, enable **Use product answers on live calls**. Enter the product name, the language of the approved text and a short overview. Use **Answer topic** to add the website, installation steps by device, audio setup, prices, trial limits and support route. Leave unverified answers blank. Spell out domains as you would pronounce them on a phone. Keep the website and pricing answers current when the source pages change. A product agent uses these answers as the source of business facts. Shop and property agents use their own separate settings.

**Try a question without calling** tests the instant answers and follow-ups on the device. It does not send questions to the speech provider. On live calls, the gateway resolves clear questions locally. For ambiguous wording it asks the model to select an approved topic using recent turns. Missing answers, invalid selections and service timeouts produce an uncertainty response. A switch to another language may require translation by the provider. The call still identifies the assistant as AI. A callback request in a transcript does not schedule a call.

**Add quiet room tone to live calls** enables a loop of generated office ambience. Preview it and choose Soft, Balanced or More audible. Previously enabled agents default to Balanced. The gateway runs one playback clock for the 8 kHz office and speech samples. It lowers the background when the agent speaks, leaves recognition audio untouched and stops playback when the call ends. Check the X-CallWins-Ambience response header on the voice health endpoint after deploying. An unavailable asset leaves the call in clean speech mode.

For Telugu product calls, use everyday wording and one idea per turn. Save each minute pack as a separate sentence, for example “20 మినిట్స్‌కి 199 రూపాయలు.” This lets the agent repeat only the relevant approved sentence when someone asks about one pack. Keep renewal terms in the subscription answer. A brief acknowledgment mid-answer can pass without an interruption. An actual question, a sustained interruption or a stop request takes priority. Save the agent before testing. New calls use the new settings. Existing call receipts preserve the original settings, and a pending campaign needs a fresh draft after agent changes.

## Live bulk campaigns

1. Deploy the hosted voice service and the campaign routes. Apply the [live campaign migration](supabase/migrations/202612250002_live_campaigns.sql) and run [the scheduler setup](supabase/campaign-scheduler.sql) once on the production Supabase project. If hosting elsewhere, change the target domain in the scheduler before installing it. Check that the named job is active and succeeds in Supabase Cron. The standalone practice worker is independent.
2. In **Campaigns → Live campaigns**, choose **New live campaign**. Choose an agent, upload or paste a CSV with name and phone columns, or select saved contacts. Additional columns populate matching placeholders in the brief. Select a caller ID, IST dates, hours, weekdays, holiday exclusions, recent-call suppression and any unanswered retry delays. The closing hour and stop time are exclusive. The limit is 2,000 input rows per draft. The current pilot allows one simultaneous call.
3. Save the draft. Review all recipients and exclusions, including normalized duplicate numbers. Only recipients on the operator’s approved list can be dialed. The fixed pilot account remains restricted to its configured number. Check the maximum number of attempts, including retries, and confirm permission for calling and transcription before launch. This is an attempt limit. Phone, speech and model charges depend on provider usage.
4. The queue runs independently of an open tab. The scheduler checks every 15 seconds and sends a short-lived one-use ticket only when a campaign is due. The worker reserves each attempt in the private table before submitting it. A competing tick can reconcile the existing receipt. It cannot send that attempt again. The gateway checks current approval, schedule, operator, agent and opt-out state again before dialing.
5. **Pause** stops new attempts. **Cancel campaign** permanently stops that list. Calls already handed to the carrier can finish. An unanswered call can retry only after the selected delay during a permitted window. Missing receipts pause the queue for review. Check the carrier history before making a new request. A changed agent requires a new draft.
6. Open **Recipients & results** to search, review individual attempts, talk time and reported carrier charges, or export the list. **Conversations** opens the matching call history with transcripts. A missing charge means the carrier has not provided a verified amount.

## Instant Leads

For a manual callback, POST to the agent endpoint shown in **Settings → Lead intake API** from a trusted server. Supply the workspace's `X-Lead-Secret`, an `Idempotency-Key` unique to the submission, and a JSON body such as the one below. Reuse the key for all retries of the same submission.

```json
{"mode":"callback","permissionToCall":true,"name":"Example customer","phone":"+919999999999","source":"Website form"}
```

This saves an opted-in request in **Instant leads → Callbacks**. An operator can review an approved number, confirm the call, and return to its conversation. An opt-out blocks calling. Omitting the mode uses the existing practice workflow.

Automatic dialing is disabled by default. It requires a separate server-side `CALLWINS_LIVE_LEAD_TOKEN` of at least 32 characters and an exact `CALLWINS_LIVE_LEAD_ROUTE` in the form `workspace-owner-uuid/agent-uuid`. Only configure these after authorizing a paid live integration. The CRM must additionally send the token as `X-Callback-Token`, set `mode` to `live-callback`, and supply both `callNow` and `permissionToCall` as true for an immediate, consented call. Only verified operators and already approved recipients are eligible. Keep both credentials on the server. Each lead retains one call ID, including on duplicate delivery or lost responses. A queue response does not establish that the phone connected.
