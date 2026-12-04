# Live outbound calling with CallsWins

CallsWins sends an outbound call through Vobiz Programmable Voice. Sarvam Saaras v4 transcribes the caller, Sarvam 105B Conversations generates replies from the agent brief, and Cartesia Sonic 3.6 speaks the replies. The gateway exchanges 8 kHz G.711 μ-law audio with Vobiz over a secure WebSocket. The workspace shows the call status and the transcript after sync. The pilot supports one active call on a single gateway when configured as shown below.

Outpero names Cartesia and Sarvam on its deployment page. CallsWins uses those two vendors and chose its own model versions, voices, call flow and Vobiz carrier. The Outpero disclosure offers its current service provider list on request. [Outpero deployment](https://outpero.com/deploy) · [Outpero security disclosure](https://app.outpero.com/security)

## Accounts and first-month budget

Published prices checked December 4, 2026. Your total depends on the Vobiz quote and where you run the gateway.

| Provider | What to open | Startup cost and usage |
| --- | --- | --- |
| Cartesia | Create an API key and choose a stock voice for your pilot language. Save its voice ID. | Free evaluation includes 20,000 credits monthly. Pro is **US$5/month**, includes a commercial use license and 100,000 credits monthly. [Console](https://play.cartesia.ai/) · [Pricing](https://www.cartesia.ai/pricing) · [Voice library](https://www.cartesia.ai/voices) |
| Sarvam | Create a **Model APIs** key. The same key handles streaming recognition and chat. | **₹0 upfront** on pay as you go with the **₹100 signup credit** Sarvam offers verified users. Streaming speech recognition is ₹0.49/min. Its published 105B Conversations introductory rate is ₹10 per million input tokens and ₹25 per million output tokens through the end of 2026. [Dashboard](https://indus.sarvam.ai/) · [Pricing](https://docs.sarvam.ai/api/getting-started/pricing) |
| Vobiz | Choose the **India data region**, complete business KYC, and request an Indian outbound-enabled caller ID with **Streaming Calls**. Request Programmable Voice API access, bidirectional audio, and one channel. Ask which DLT steps apply to your number series and call type. | **Quote required.** Ask for activation, the `+91` number rental, the minimum wallet deposit, and the outbound and streaming per-minute rates. [Sign up](https://console.vobiz.ai/auth/signup) · [India quote](https://www.vobiz.ai/sip-trunking/pricing/in/) · [India calling setup](https://www.vobiz.ai/docs/compliance/india/calling-regulations) |
| Supabase and hosting | Use your connected Supabase project. Give the gateway a public HTTPS hostname with WebSocket support and a persistent disk. | Supabase cost depends on your existing plan and usage. Gateway hosting depends on where you run it. |

## Connect the accounts

1. In Supabase Auth, enable email confirmation and set **Site URL** to your CallsWins origin. Sign in to CallsWins with the confirmed account you will use for test calls. Set `TAALPOST_LIVE_OPERATOR_EMAILS` to that email. You can seed consenting `+91` test destinations with `TAALPOST_LIVE_TEST_NUMBERS`. Approved operators can add and remove their own test recipients in **Integrations → Live test recipients**. CallsWins checks the workspace do-not-call list. [Supabase Auth URL configuration](https://supabase.com/docs/guides/auth/redirect-urls)
2. In Vobiz, get the Auth ID, Auth Token and approved outbound caller ID. Set `VOBIZ_AUTH_ID`, `VOBIZ_AUTH_TOKEN` and `VOBIZ_FROM_NUMBER` with the default full `+91` caller ID. **Integrations → Business caller IDs** lists eligible active voice numbers on the connected Vobiz account. Operators can choose one of these lines for each live call. Provision additional lines through Vobiz. CallsWins supplies the answer and hangup callback URLs on each request. [Vobiz streaming API guide](https://www.vobiz.ai/docs/integrations/websockets)
3. Set `SARVAM_API_KEY`, `CARTESIA_API_KEY` and `CARTESIA_VOICE_ID`. Set `CARTESIA_VOICE_ID_TE` or another language override when you pick a different stock voice for that language. [Sarvam streaming STT](https://docs.sarvam.ai/api/api-guides-tutorials/speech-to-text/realtime-streaming) · [Cartesia model and language support](https://docs.cartesia.ai/build-with-cartesia/tts-models/latest)
4. Run the gateway with Node.js 22.13 or later. Store its SQLite database on a persistent disk accessible to one process. Terminate TLS at a reverse proxy and pass secure WebSocket upgrades to the gateway. Set `TAALPOST_GATEWAY_PUBLIC_URL` to the public HTTPS origin. Configure the app with the same origin followed by `/jobs` in `TAALPOST_TELEPHONY_URL`. Generate one shared secret of at least 32 characters and set `TAALPOST_TELEPHONY_TOKEN` in both processes. Keep provider API keys in the gateway environment. Set `TAALPOST_GATEWAY_MAX_CALLS=1` for one calling channel.
5. Put local settings from [.env.example](.env.example) into your existing `.env.local` without overwriting your Supabase settings. In production, use your host's server-side secret settings. To generate a gateway secret locally, run `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Set a separate `TAALPOST_LIVE_RECORD_KEY` on the app to preserve call receipt access across gateway token rotations.

## Start and place the first call

Run `npm run gateway` in the gateway environment. Its `/health` endpoint should return `{"ok":true}`. Then set `TAALPOST_ENABLE_LIVE_CALLS=true` in the app and restart it. Run `npm run dev` for local testing.

Keep the same gateway database and record-signing key when changing a temporary gateway hostname. Refresh older calls once at the original hostname to upgrade their receipts before changing the address.

Sign in to CallsWins and open **Voice agents → Place live test call** on an agent. Choose or add an approved test number, select a caller ID when more than one is available, confirm permission to call, and select **Place real call**. Answer the phone, ask a question, then hang up. Open that call in **Conversations** for the status and transcript. Choose **Refresh carrier status** to check for updates or **Generate AI call notes** on a completed call with caller speech. Sarvam reads the transcript when you request notes. The result is saved with the call and available in CSV exports. Test each language and voice combination before using it with customers. Live calls use the configured Cartesia voice for the agent’s language. The agent editor’s voice presets are for simulations.

Inbound calls, campaigns and public lead intake continue to use simulations. The pilot sends caller audio to Sarvam for transcription and agent replies to Cartesia for synthesis. CallsWins saves the call status and text transcript in the gateway database, then syncs them to the operator’s workspace.

## Review live costs

Open **Billing & usage → Live calling usage** to see call requests, connected time and outcomes for the last 7, 30 or 90 days in India time. The Vobiz total includes settled call and streaming charges that CallsWins has retrieved. It excludes AI provider charges and number rental. If a completed call is missing its charge, open it in **Conversations** and select **Refresh carrier status**. Vobiz may take time to settle the call record. [Vobiz call detail records](https://www.vobiz.ai/in/products/sip-trunking/#observability)
