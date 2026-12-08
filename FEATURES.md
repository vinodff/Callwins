# CallsWins feature tracker

The inventory follows Outpero's public product and pricing descriptions. Its signed-in workspace remains unverified. [Outpero platform capabilities](https://outpero.com/voice-ai-platform) · [Outpero pricing and features](https://outpero.com/pricing)

| ID | Priority | Feature | Status | Dependency |
| --- | --- | --- | --- | --- |
| 01 | P0 | Public home, brief builder and language handoff | Browser-tested. Custom drafts carry over to the matching account after email confirmation in the same browser. | Browser storage and optional speech recognition for dictation |
| 02 | P0 | Email signup, sign-in, logout and local password change | Verified locally | SQLite or Supabase Auth |
| 03 | P0 | Agent creation, editing and deletion | Verified locally | Workspace storage |
| 04 | P0 | Instant lead intake, saved contacts and do-not-call | Simulated calls. Lead replay and contact variable preservation covered. | Server key for hosted intake. Live lead-triggered dialing pending. |
| 05 | P0 | Campaign CSV import, mappings, scheduling, pause and retry | Simulated calls. Rechecks recent contact before sending a queued first attempt. | Optional background worker. Live campaign dispatch pending. |
| 06 | P0 | Conversation search, filters, details and CSV export | Live and simulated calls share search and export, with status and transcripts. | Workspace storage |
| 07 | P1 | Voice gallery and original samples | Browser-tested | Local audio assets |
| 08 | P1 | Pricing and channel calculator | Browser-tested | Illustrative rates |
| 09 | P1 | Contact and partner applications | Browser-tested | Server key for hosted inbox |
| 10 | P1 | Workflow walkthroughs, language pages, industry templates and guides | Browser-tested navigation | Public routes |
| 11 | P1 | Google sign-in and email password recovery | Adapter-tested | Configured Supabase and Google |
| 12 | P1 | Hosted workspace persistence and account isolation | Verified on hosted Supabase | Supabase Auth, Data API and migrations |
| 13 | P0 | Inbound and outbound conversations with transcripts and call history | Live outbound test pilot and an English incoming message-taking flow for shops. | [Carrier and phone setup](LIVE-CALLS.md). Each incoming line needs a forwarding test. |
| 14 | P1 | Calendar, CRM, WhatsApp, transfer and signed webhook events | Simulated action previews. | Production credentials and delivery workflows pending. |
| 15 | P0 | Test recipients, business caller IDs and channel capacity | Approved operators manage recipients and select active Vobiz caller IDs. | Vobiz manages number provisioning and calling channels. |
| 16 | P1 | Usage and wallet | Live usage by date, status and agent. Settled Vobiz call charges show with reporting coverage. | AI provider costs and wallet payments are outside the live report. |
| 17 | P1 | Live call summaries and next steps | On-demand Sarvam notes with transcript and follow-up suggestion. | Call recordings and custom extraction fields pending. |
| 18 | P2 | Carrier compliance and dispatch recovery | Approved test destinations and same-request retry for an uncertain receipt. | Production carrier route and registration. |
| 19 | P0 | Telugu property-enquiry agent and public demo | Editable project facts, guided practice, and structured notes after an approved property test syncs. | Updated calling gateway for live property tests. |
| 20 | P0 | Property follow-up inbox and site visit schedule | Consented website enquiries, requested callbacks, 30-minute reservations, rescheduling, and attendance. Practice and real reservations are separate. | Live carrier tests still use approved numbers. Booking is inside CallsWins. |
| 21 | P0 | My shop setup and incoming practice | Guided shop details and five practice situations in English, Hindi, and Telugu. | Runs inside CallsWins. Incoming carrier routing is separate. |
| 22 | P0 | Shop callback requests | Manual and forwarded requests, callback permission, missed-call inbox, optional owner email, due times and opt-outs. | Incoming capture needs an assigned line. Email needs an opted-in owner, configured sender and running alert worker. |
| 23 | P0 | Live test connection check | Approved operators can check the connection. The dialer blocks new live tests when caller ID verification fails. | Live carrier credentials and reachable gateway. |

All four migrations were exercised on isolated PostgreSQL 18.4 and applied to the connected CallsWins Supabase project. A hosted access check confirmed the application server can read the new incoming-call receipt table and anonymous access is denied. Earlier hosted checks covered guest sign-in, persisted lead intake and workspace isolation. The Vobiz outbound path has completed a live test. Incoming shop calls still require a real busy-line and no-answer test on the shop’s phone.

## What to build next

Start with small real-estate teams that follow up on new enquiries in Telugu. Ask pilot users to create an agent from the site-visit template, run a practice call, and review the result on their phones. Measure how many reach the result without help and how long it takes.

| Order | Improvement | What customers gain | Measure |
| --- | --- | --- | --- |
| 1 | Connect one lead source and guide an approved live test | Enquiries from an existing form or CRM can get a timely call after the team verifies the number, permission, and calling hours. | Median time from enquiry to first call attempt |
| 2 | Add a follow-up inbox with appointment booking | The team can see who needs a callback, confirm a time, and assign a lead to a person. | Visits booked and attended per 100 eligible enquiries |
| 3 | Show outcomes and cost together | Owners can see what calls produced and verify which charges are known before expanding. | Cost per qualified lead and booked visit, with charge coverage shown |
| 4 | Translate the core workspace and keep setup guided | Staff can create agents, read results, and recover from errors in Telugu, Hindi, or English. | Completion without help across languages, devices, and keyboard use |

Live lead-triggered calling, live bulk campaigns, and delivery to calendar or CRM still need production connections. The existing practice flow is ready for usability sessions while those connections are developed.

## Try the property pilot

1. Open **Try a property call** from the CallsWins homepage, try a sample case, and choose **Set up my property agent**. Add the project's verified details before placing an approved test call.
2. Run an interested or callback practice call. Open **Follow-ups → Practice** to review the result and try booking a slot without using real availability.
3. For a real prospect who agreed to receive a call, use **Instant leads → Save to property follow-ups**, or connect one form through **Settings → Lead intake API**. A saved enquiry creates a task for your team. An approved operator can prepare a live test from the enquiry and confirm the recipient separately.
4. Open **Follow-ups → Enquiries and live tests**. Add times when your team can show the property, reserve a slot once the buyer agrees, then record attendance after the visit.

For a website integration, send `mode: "property-enquiry"`, `name`, `phone`, and `permissionToCall: true`. The form can also send `source`, `budget`, `preferredArea`, or `timeline`. Set the `X-Lead-Secret` header from your server and use the same `Idempotency-Key` for retries of that submission. The accepted response includes `followUpId`.

The reservation records the agreed time inside CallsWins. Buyer confirmations, Google Calendar sync, and automatic outbound callbacks require a separate connection. For the pilot, compare attended visits per 100 eligible enquiries with the team's usual follow-up.

## My shop

From the homepage choose **Set up my shop**. Save the shop's details, practise an incoming question, then use **Customer requests** for callbacks that need attention. Practice requests stay in their own view. See the [local-shop research and remaining priorities](LOCAL-SHOP-RESEARCH.md).
