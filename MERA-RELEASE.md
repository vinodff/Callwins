# Mera release and verification

**Release scope — single-line pilot.** The evidence below records the pre-deployment tests. The production knowledge table and voice job handoff column were subsequently applied and checked. Keep the recipient restriction in place. Verify the companion service separately before enabling WhatsApp for a call. Staff transfers require a verified destination and carrier capacity. Wider rollout depends on the live checks below.

## Evidence by phase

| Phase | Check | Result |
| --- | --- | --- |
| 1. Last conversation | Replay the 10 original customer turns, with carrier playback acknowledgments. The eight historic assistant turns are comparison labels. | Passed. One introduction, a clarification for unclear quantity, one simulated WhatsApp submission after confirmation and a link on the repeated question. No recording of that call was used. |
| 2. Listening | Separate the start, end and final transcript events. Bind only public product and speaker names plus WhatsApp and MCQ terms. Preserve room audio on the outbound channel. | Passed playback, stale checkpoint, interruption, split thanks and 100 synthetic pauses of 180 to 849 ms. Actual mobile interruption rates need a carrier sample. |
| 3. Conversation | Test language and name detours, price corrections in words and digits, device memory, topic changes, cancellation and a new call. | Passed. The 100-case set found three brittle utterances during development. The corrected version passed all three runs of each case. Add new holdouts for future releases. |
| 4. Sync | Import a PDF, read permitted website content, test failed refreshes, stale reviews, approval, rejection and restore. | Passed local browser and backend checks. Daily hosted refresh and the business pages need staging verification. |
| 5. Evidence | Test multilingual concept and keyword search, conflicting selections, source isolation and protected amounts. | Passed. A separate Sarvam smoke test exposed a problem with the combined intent and evidence prompt. A smaller evidence selector then returned the stored CV upload and privacy answers. Name, unrelated topic and unsupported refund probes also produced the expected behavior. |
| 6. Follow-up | Replay consent through the signed action handler. Test interrupted, expired, changed and repeated requests and pending prices. | CallWins tests and four Deno bridge tests passed with simulated sends. No provider delivery receipt. |
| 7. Team | Test team hours, time zones, confirmed callback queue, staff acceptance, busy and failed lines, two-leg joins and opt-out. | Passed with a simulated carrier. Live transfer remains off. |
| 8. Release | Run type checks, build, backend tests, browser tests and listening preparation. | TypeScript and production build passed. 203 backend tests and 33 Playwright tests passed. Three blind listener forms are ready. No human preference score yet. |

The production route uses the gateway's existing Sarvam and Cartesia integrations. [Sarvam keyterm guidance](https://docs.sarvam.ai/api/api-guides-tutorials/speech-to-text/how-to/keyterms) describes the streaming bias terms. [Realtime transcription](https://docs.sarvam.ai/api/api-guides-tutorials/speech-to-text/realtime-streaming) documents the speech events. No competitor's private configuration was assumed.

## Repeatable checks

Run these from the CallWins root. The replay uses a deterministic model stand-in and synthetic 8 kHz media. It tests routing and authorization. The 300 runs do not estimate the probability of real recognition or model errors. Playwright uses a separate local workspace with live calling disabled. Serial execution avoids cold-start timeouts on this Windows machine.

```powershell
npm run typecheck
npm run voice:replay
npm test
npm run build
npm run test:e2e -- --workers=1
```

The following optional commands use configured speech account credits. The first uses synthetic prompts with real Cartesia synthesis and Sarvam streaming recognition. The second creates a fresh listening pack and keeps a private answer key. Neither command has a telephone or messaging transport.

```powershell
npm run voice:loopback -- --synthetic
npm run voice:listening -- prepare .taalpost/listening
```

In the last loopback run, all eight checks passed. A first run uncovered a Telugu refusal followed by thanks and goodbye. That input is now a gateway regression. The measured interval from the end of the generated question to the first response bytes ranged from 885 to 1,095 ms, with a median of 944.5 ms. The figures exclude the carrier, live knowledge lookup, receiver playback, natural caller pauses and delivery actions. Synthetic test prices are fixtures. Never copy them into a customer profile.

One Telugu listener uses each separate HTML file. Collect all three JSON ballots in the original folder containing the private key. Keep the key private. Score with `npm run voice:listening -- score <folder>`. Each listener gets seven wording, seven pace and six ambience pairs in randomized order. Results include both and neither. At least 42 of 60 selections must favor the candidate. These controlled comparisons isolate individual settings. They are not recordings of two deployed versions.

## Safe release order

1. Snapshot both code revisions and production settings. Pause outbound campaigns before switching versions. Keep the existing operator allowlist and approved recipient restrictions in place.
2. Apply [knowledge](supabase/migrations/202612250003_knowledge.sql) and [handoff](supabase/migrations/202612250004_voice_handoff.sql) after the base workspace and voice job migrations. Both migrations plus the ConvoWins bridge migration passed an isolated PostgreSQL schema test with fixture dependencies, server-role reads, browser privilege checks and revision validation. Check the real PostgREST projection in staging before activation.
3. Follow [Knowledge](KNOWLEDGE.md). Enable the same approval store on the app and hosted gateway. Import only the agent's verified pages, confirm language and approve changed terms. A missing, stale or unavailable approval store withholds protected answers. Standalone unsigned product jobs cannot establish ownership and also withhold commercial terms.
4. Follow [ConvoWins](CONVOWINS.md) in the sibling project. Deploy the receipt migration, compatible engine and webhook, signed function and matching templates together. Keep the WhatsApp switch disabled until the same-owner connection and sender are verified. An accepted request needs a separate delivery receipt. Avoid manual resends when the result is uncertain.
5. Follow [Handoff](HANDOFF.md). Configure verified lines by owner and agent. Check the team time zone and hours, two simultaneous carrier legs and conference permissions. Enable callbacks explicitly. They create a task for staff. No automatic redial.
6. Run `npm run voice:check -- <owner-uuid> <agent-uuid>` in the target environment. The command performs read-only checks and prints no credentials. Local environment settings and production values can differ. Resolve each hold before enabling that feature. A successful preflight still requires provider receipts and human checks.
7. Use offline replay, staging with mock actions, then one explicitly authorized test line, Mera's workspace and finally selected agents. Obtain fresh consent for actual calls, transcription and any transfer. Listen on the receiving phone. Verify the exact WhatsApp details, official URL, delivery timestamps and private staff brief. Keep any separate test operator unchanged.
8. For an authorized sample, compare ordinary replies separately from retrieval and actions. Target median at most 1.2 seconds, p95 at most 2.5 seconds, and at most 2 false interruptions per 100 pauses with no regression. Require at least 95 of 100 conversations passing all three runs and 9 of 10 per category. Any unsupported price, wrong recipient, cross-workspace fact, duplicate action or false delivery claim blocks rollout.

## Monitoring and rollback

Enable `CALLWINS_VOICE_METRICS=true` for timings without transcripts or contact IDs. Look at recognition, lookup, decision, first audio, playback, interruptions and failure counts separately. A first audio event marks the first outbound frame. The playback checkpoint marks the end of the utterance. Use a receiver-side recording with consent to measure actual audible delay. Compare calls resolved, requested messages delivered, conferences joined and callbacks completed separately. Reconcile the two Vobiz legs and speech usage against actual invoices. Count the total cost per resolved call and time to resolution against the pre-release sample.

Pause the campaign and disable affected features on the first critical incident. Use `TAALPOST_ENABLE_LIVE_CALLS=false` for new live calls, `CALLWINS_DISABLE_WHATSAPP=true` for new message actions and `CALLWINS_ENABLE_HANDOFF=false` for transfers. Drain active calls before rolling back app and gateway together. Leave knowledge revisions, outstanding approvals, idempotency receipts and callback tasks intact. If the prior version cannot enforce pending terms, keep commercial calls paused. Add a redacted regression for each incident before resuming.
