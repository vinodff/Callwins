# CallWins

CallWins is a multilingual calling workspace. Create an agent, import contacts, rehearse inbound and outbound calls, and review the results. It includes an original public website and voice library.

## Run locally

Use Node.js 22.13 or later.

```powershell
npm ci
npm run dev
```

Open [CallWins](http://127.0.0.1:3000) and choose **Create a workspace** to start with a private, empty workspace and password sign-in. Practice calls are available after you set up an agent. Local accounts, calls and campaigns are saved in `.taalpost/workspace.sqlite`. Public requests are stored in `.taalpost/requests.sqlite` unless the database path is overridden.

## Supabase

1. Apply the SQL files in [supabase/migrations](supabase/migrations) in order.
2. Copy [.env.example](.env.example) to `.env.local`. Set `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY`. Lead intake, the public request inbox and the hosted campaign worker use the server-only secret key. Legacy projects can use `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY`. [Find your Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys#find-your-keys)
3. Email sign-up follows the project's confirmation settings. Allow the app's `/api/auth/callback` in Supabase Auth redirect URLs for email recovery. To show Google sign-in, also configure Google as a provider and set `TAALPOST_GOOGLE_SIGN_IN=true`. Playwright uses disposable local workspaces for its seeded fixtures.
4. Set `TAALPOST_PUBLIC_ORIGIN` to your canonical app origin when Next.js sits behind a reverse proxy.

The PostgreSQL migrations scope workspace access to the authenticated owner. The application also supports SQLite for development. [Supabase PKCE documentation](https://supabase.com/docs/guides/auth/sessions/pkce-flow) · [Supabase Google setup](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)

## Live bulk campaigns

Verified operators can create, review, start, pause and cancel [live campaigns](HOSTED-VOICE.md#live-bulk-campaigns). The hosted scheduler uses Supabase and the same Vobiz gateway as single calls. Each recipient must already be approved. Existing practice campaigns remain isolated.

## Process practice campaigns with the browser closed

Set `TAALPOST_CAMPAIGN_WORKER=1` in `.env.local`, restart the app, and run `npm run worker` in a second terminal. Run a single worker process against the same database. It uses persisted campaign settings and works through pending calls and due retries. When the worker is disabled, the open workspace processes campaign simulations.

## Integration points

- **Shop missed calls.** Shops keep their published number using conditional busy and no-answer forwarding. CallWins captures an incoming message, offers a callback, and alerts the owner in the workspace and optionally by email. See [missed-call setup and the forwarding test](LIVE-CALLS.md#missed-calls-on-a-shops-existing-number).

- **Lead intake.** Settings shows an agent endpoint and workspace secret. See the app's [developer guide](http://127.0.0.1:3000/docs) for the API and idempotency header. CSV imports and the intake API can pass named variables such as `area` to an agent brief using `{area}`.
- **Public request inbox.** Contact and partner forms return receipt IDs. Operators can read the `taalpost_requests` table in SQLite or Supabase. Its Supabase permissions are server-only.
- **Live outbound pilot.** An approved operator can place a call from an agent to an allowlisted `+91` test number using Vobiz, Sarvam and Cartesia. See [Hosted voice on Vercel](HOSTED-VOICE.md) for the managed route and [Live call setup](LIVE-CALLS.md) for the standalone gateway and first-call checklist.
- **Simulations.** Test numbers, call outcomes, integration events, signed webhook previews and wallet credits are labeled simulations. The pricing page calculates illustrative charges. The voice library uses original synthesized opening lines. Dictation uses the browser's speech recognition capability when available.

## Checks

```powershell
npm run typecheck
npm test
npx playwright install chromium
npm run test:e2e
npm run build
```

[Feature tracker](FEATURES.md)
