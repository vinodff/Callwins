# Personalized WhatsApp follow-ups during live calls

Verify the companion receipt columns in 20261225010000_sales_languages_receipts.sql, the receipt updates in wa-webhook/handler.ts, the callWinsPhone and templateVersion checks in _shared/engine.ts, and the signed function entry in supabase/config.toml before deploying callwins. These dependencies exist in the companion working tree. A clean checkout can have an older version. Deploy the bridge migration 20261225160000_callwins.sql and the matching functions together. Disable the integration if any guard is absent.

Live campaigns support a separate opt-in on new product campaigns. Verify the connected HTTPS website on the draft and start confirmation. The worker rechecks the connection for each recipient. Existing campaigns keep their original settings.

In **Integrations → WhatsApp via ConvoWins**, check the sender suffix and website and choose **Connect ConvoWins**. This requires a verified live operator and exactly one active WhatsApp sender in a ConvoWins workspace owned by the same verified email. InterviewWin sales workspaces supply the website automatically. Other businesses enter their HTTPS website on first connection.

Under **Voice agents**, open the live call dialog. Check the destination, website and WhatsApp checkbox. The agent asks permission only when the caller requests a message. A separate affirmative turn or clear repeated request within 60 seconds of the offer authorizes one message to the dialed number. Playback must first be acknowledged by the carrier. Interruption of the question, a topic or language change, refusal or an expired offer requires a new request. This consent never enrolls the contact in broadcasts.

For a product call, the voice gateway passes only approved topic keys such as Windows installation or pricing. The app looks up the current approved answers for this agent at confirmation. A general request uses recent topics or the overview. The app omits prices awaiting review and sends other relevant details, the website and an invitation to check pricing with the team. It never copies the caller's words or the model's response into WhatsApp. The greeting uses the current call language (Telugu, Hindi or English). Reviewed answers remain in their original language. An explicit request for only a link or a call without a product profile uses the website template. The connected website is the only link source.

Disconnecting invalidates the old link ID. Calls already in progress cannot use a replacement connection. **Refresh status** in Integrations shows the latest request on the active connection. ConvoWins reserves one receipt per owner and call before contacting WhatsApp. A provider message ID and saved inbox message produce `accepted`. Delivery and read timestamps come separately from WhatsApp. A timeout or missing receipt can leave `sending` or `unknown`. Check the inbox and Meta receipt before any manual follow-up. Automatic retries are disabled. A blocked request or missing approval can stop before reservation, so an older receipt may remain visible.

## Server setup

### Optional fixed-recipient pilot

When both owners authorize a specific test, set the production-only sensitive variable `CALLWINS_PILOT_WHATSAPP` to a JSON object with `owner`, `agentId`, `phone`, `senderOwner`, `link`, `sender` and `website`. Use the fixed test operator UUID, one agent ID, the sole approved E.164 test number, the sending CallWins operator UUID, the current ConvoWins link UUID, the four-digit sender suffix and the exact connected HTTPS URL. Keep these values out of the repository. The sending operator must remain verified and allowlisted. The scoped route checks the live connection both before the call and at message confirmation. It does not authorize campaigns or disclose the other workspace's inbox. To revoke the pilot, remove the variable and redeploy, or disconnect the source link for immediate revocation.

### Standard connection

1. Apply the ConvoWins migration 20261225160000_callwins.sql and deploy the callwins Edge Function to the project configured in lib-live/convowins.ts. This function verifies its own request signatures.
2. Set the same dedicated 32-byte random secret, encoded as hex, as CONVOWINS_CALL_KEY in the Edge Function environment and the CallWins production server. Keep it out of browser variables. Configure TAALPOST_CALL_ACTIONS_URL as https://callwins.live/api/live/actions on both the app and hosted voice gateway. Redeploy both when rotating credentials.
3. Apply the CallWins knowledge migration and enable `CALLWINS_KNOWLEDGE_ENABLED=true` in the app and hosted gateway. Review the product facts and pending commercial changes. Product messages require the ConvoWins connection. Deploy the bridge first, then the app and matching voice gateway together. Drain old calls before switching as the app requires fresh confirmation metadata.
4. A phone call alone never opens the WhatsApp reply window. Outside an open 24-hour window, the sender must have the exact **approved utility templates** below in the current locale, with no buttons, header or footer. A missing template, altered copy, wrong locale or oversized message stops delivery. The bridge will never substitute an unapproved message or send a link alone when the caller requested available details.
5. Run `npm run typecheck` and `npm test` in CallWins. In ConvoWins run `deno test --allow-env supabase/functions/callwins/handler_test.ts`. Both test suites use simulated provider responses. A carrier test and WhatsApp delivery require a fresh authorized recipient and a working sender.

## Templates

For `callwins_requested_details`, body variable `{{1}}` holds the approved details and `{{2}}` holds the website. For `callwins_website_link`, `{{1}}` holds the website. To get the exact localized template bodies including line breaks, run this command in the ConvoWins project. It only prints the templates.

```sh
deno eval 'import { message } from "./supabase/functions/callwins/handler.ts"; for (const [locale,language] of [["te","Telugu"],["hi","Hindi"],["en","English"]]) { console.log(locale,"callwins_requested_details\n"+message(language,"{{2}}","{{1}}")); console.log(locale,"callwins_website_link\n"+message(language,"{{1}}")); }'
```

For example, this is the Telugu `callwins_requested_details` body.

```text
ఇదిగోండి, కాల్‌లో మీరు అడిగిన వివరాలు
{{1}}

వెబ్‌సైట్ లింక్
{{2}}

ఇంకేమైనా అడగాలంటే ఇక్కడే మెసేజ్ చేయండి.
```
