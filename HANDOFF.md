# Attended transfers and manual callbacks

The [hosted gateway](HOSTED-VOICE.md) can ask a staff member to take over an active customer call. Each saved agent has separate routing and callback settings. Both start off. The standalone SQLite gateway and local practice mode do not dial staff or collect team requests.

## Configure one agent

1. Apply [the private voice job migration](supabase/migrations/202612250004_voice_handoff.sql) after the base hosted voice migrations. Only the server role should be able to access this table. Keep the hosted route active for the duration of every call.
2. Verify the staff number, the staff member’s permission to receive these calls and your account’s ability to place two simultaneous calls, transfer a streaming call, and use conferences. The second leg has separate carrier charges. Reconcile these in Vobiz. The workspace's customer charge covers only the customer leg.
3. Set `CALLWINS_HANDOFF_NUMBERS` on the server to JSON keyed by workspace owner UUID, then agent UUID. Use the verified Indian mobile numbers for that agent. For example, the structure is `{"OWNER_UUID":{"AGENT_UUID":["+91XXXXXXXXXX"]}}`. The placeholders are invalid and cannot be dialed. Set `CALLWINS_ENABLE_HANDOFF=true` only after verification. Existing hosted voice and live calling settings must also be enabled. To suspend all new transfers, disable the handoff flag.
4. In **Voice agents → Team transfers & callbacks**, choose one approved line and set the working days, hours and team time zone. The default is India Standard Time. The end time is exclusive. Save. To collect callback requests alone, leave live transfers off and enable callback collection. The workspace, agent, consent and do-not-call checks apply to each request.

## What happens on a call

1. Mera offers to check availability for prices waiting for approval, or after repeated failed clarification. An explicit request for a human also starts the check. An availability check never dials anyone. The caller must agree after hearing the transfer prompt. A backchannel such as “హా” does not authorize a call. Confirmation expires after 30 seconds.
2. After the customer hears the hold message, the server rechecks the staff line and reserves one attempt on the original job. Mera stays connected during the attempt. The team hears a short briefing consisting of the language and topic. Private prompts, caller text, phone numbers and prices stay out of the briefing.
3. The team member must press 1 in [Vobiz Gather](https://www.vobiz.ai/docs/xml/gather) and join a private [conference](https://www.vobiz.ai/docs/xml/conference). The gateway checks the signed, purpose-specific callback, job, carrier leg and room. Only then does it [redirect the customer](https://www.vobiz.ai/docs/call/transfer-call). The customer's [conference entry event](https://www.vobiz.ai/docs/xml/conference/conference-callbacks) confirms success. A successful HTTP request by itself is insufficient.
4. A busy staff line, a timeout, a rejected transfer or a staff decline keeps Mera on the customer's stream. If the staff member leaves while Vobiz fetches the customer redirect, a one-use resume stream can restore the conversation within the original call limit. The two legs retain the original hosted call deadline. A terminal carrier disconnect cannot be resumed. There is no automatic redial.
5. When enabled, callbacks require a time preference and separate consent for the same customer number. Mera confirms that the request was saved only after a successful write. The time is a preference, never a confirmed appointment. Operators can refresh the agent's queue and mark each item complete. Opted-out recipients are hidden behind a do-not-call warning. There is no automatic scheduler or staff notification. The queue permits 100 open requests per agent and retains recent completed items.

## Release checks

Run `node --import tsx --test tests/backend-handoff.test.ts tests/backend-hosted-gateway.test.ts tests/backend-voice-replay.test.ts` and `npm run typecheck`. These tests use synthetic calls. They do not require provider credentials or place calls.

Before enabling a production destination, use a consented pilot to check playback in both directions, digit acceptance, the two matching conference events, staff rejection and a callback saved to the correct agent. Compare the two leg records with Vobiz billing. Check that no transfer occurs outside the configured hours and that disabling the flag blocks a second attempt. A real network test requires permission from both participants.
