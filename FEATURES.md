# CallsWins feature tracker

The inventory follows Outpero's public product and pricing descriptions. Its signed-in workspace remains unverified. [Outpero platform capabilities](https://outpero.com/voice-ai-platform) · [Outpero pricing and features](https://outpero.com/pricing)

| ID | Priority | Feature | Status | Dependency |
| --- | --- | --- | --- | --- |
| 01 | P0 | Public home, brief builder and language handoff | Browser-tested | Browser speech recognition for dictation |
| 02 | P0 | Email signup, sign-in, logout and local password change | Verified locally | SQLite or Supabase Auth |
| 03 | P0 | Agent creation, editing and deletion | Verified locally | Workspace storage |
| 04 | P0 | Instant lead intake, saved contacts and do-not-call | Simulated calls. Lead replay and contact variable preservation covered. | Server key for hosted intake. Live lead-triggered dialing pending. |
| 05 | P0 | Campaign CSV import, mappings, scheduling, pause and retry | Simulated calls. CSV and rescheduled retries covered. | Optional background worker. Live campaign dispatch pending. |
| 06 | P0 | Conversation search, filters, details and CSV export | Live and simulated calls share search and export, with status and transcripts. | Workspace storage |
| 07 | P1 | Voice gallery and original samples | Browser-tested | Local audio assets |
| 08 | P1 | Pricing and channel calculator | Browser-tested | Illustrative rates |
| 09 | P1 | Contact and partner applications | Browser-tested | Server key for hosted inbox |
| 10 | P1 | Workflow walkthroughs, language pages, industry templates and guides | Browser-tested navigation | Public routes |
| 11 | P1 | Google sign-in and email password recovery | Adapter-tested | Configured Supabase and Google |
| 12 | P1 | Hosted workspace persistence and account isolation | Verified on hosted Supabase | Supabase Auth, Data API and migrations |
| 13 | P0 | Inbound and outbound conversations with transcripts and call history | Live outbound test pilot. Inbound simulation. | [Vobiz, Sarvam and Cartesia setup](LIVE-CALLS.md). Live inbound routing pending. |
| 14 | P1 | Calendar, CRM, WhatsApp, transfer and signed webhook events | Simulated action previews. | Production credentials and delivery workflows pending. |
| 15 | P0 | Test recipients, business caller IDs and channel capacity | Approved operators manage recipients and select active Vobiz caller IDs. | Vobiz manages number provisioning and calling channels. |
| 16 | P1 | Usage and wallet | Live usage by date, status and agent. Settled Vobiz call charges show with reporting coverage. | AI provider costs and wallet payments are outside the live report. |
| 17 | P1 | Live call summaries and next steps | On-demand Sarvam notes with transcript and follow-up suggestion. | Call recordings and custom extraction fields pending. |
| 18 | P2 | Carrier compliance and dispatch recovery | Approved test destinations and same-request retry for an uncertain receipt. | Production carrier route and registration. |

All three migrations were exercised on isolated PostgreSQL 18.4 and applied to hosted Supabase. Hosted checks confirmed guest sign-in, persisted lead intake and workspace isolation. The Vobiz outbound path has completed a live test. The additional number and review workflows are exercised with provider fixtures.
