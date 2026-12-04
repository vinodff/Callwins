# Taalpost feature tracker

The inventory reflects the public site and the visible sign-in screen. Features inside Outpero's signed-in workspace remain unverified.

| ID | Priority | Feature | Status | Dependency |
| --- | --- | --- | --- | --- |
| 01 | P0 | Public home, brief builder and language handoff | Browser-tested | Browser speech recognition for dictation |
| 02 | P0 | Email signup, sign-in, logout and local password change | Verified locally | SQLite or Supabase Auth |
| 03 | P0 | Agent creation, editing and deletion | Verified locally | Workspace storage |
| 04 | P0 | Instant lead intake, saved contacts and do-not-call | Verified locally | Server key for hosted intake |
| 05 | P0 | Campaign CSV import, mappings, scheduling, pause and retry | Verified locally | Optional background worker |
| 06 | P0 | Conversation search, filters, details and CSV export | Browser-tested | Workspace storage |
| 07 | P1 | Voice gallery and original samples | Browser-tested | Local audio assets |
| 08 | P1 | Pricing and channel calculator | Browser-tested | Illustrative rates |
| 09 | P1 | Contact and partner applications | Browser-tested | Server key for hosted inbox |
| 10 | P1 | Workflow walkthroughs, language pages, industry templates and guides | Browser-tested navigation | Public routes |
| 11 | P1 | Google sign-in and email password recovery | Adapter-tested | Configured Supabase and Google |
| 12 | P1 | Hosted workspace persistence and account isolation | Verified on hosted Supabase | Supabase Auth, Data API and migrations |
| 13 | P0 | Inbound and outbound conversations with transcripts and call history | Mock-ready | Live carrier and voice providers |
| 14 | P1 | Calendar, CRM, WhatsApp, transfer and signed webhook events | Mock-ready | External integration providers |
| 15 | P1 | Business numbers and channel capacity | Mock-ready | Carrier, provisioning and KYC |
| 16 | P1 | Usage and wallet | Mock-ready | Billing provider |
| 17 | P2 | Carrier, number compliance and live recovery workflows | Provider setup pending | Carrier account and applicable registration |

Verification passed with 24 backend test groups, 6 production Chromium journeys, TypeScript and a production build. All three migrations were exercised on isolated PostgreSQL 18.4 and applied to hosted Supabase. Hosted checks confirmed guest sign-in, persisted lead intake and workspace isolation. Google OAuth and carrier services still require provider configuration for live verification.
