import type { NextRequest } from "next/server";
import { ApiError } from "../../../../lib/domain";
import { body, json } from "../../../../lib/http";
import { hasLocalPassword } from "../../../../lib/local";
import { remoteMode } from "../../../../lib/remote";
import type { Workspace } from "../../../../lib/types";
import { inboundDestinationFor, inboundStorageReady } from "../../../../lib-live/inbound-store";
import { inboundVoiceConfigured } from "../../../../lib-live/inbound-voice";
import { emailPreference, setEmailPreference } from "../../../../lib-live/missed-call-email";
import { withLiveWorkspace } from "../../../../lib-live/request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function eligibleEmail(actor: {id:string;email:string;trustedIdentity:boolean}) {
  return (remoteMode() ? actor.trustedIdentity : hasLocalPassword(actor.id)) ? actor.email : "";
}

async function setup(ownerId: string, email: string, workspace: Workspace) {
  const destination = inboundDestinationFor(ownerId);
  const configured = !!destination && !!workspace.shop && inboundVoiceConfigured() && await inboundStorageReady();
  const mail = emailPreference(ownerId, email, workspace);
  return {destination, configured, hindiAvailable: process.env.CALLSWINS_INBOUND_HINDI === "true",
    emailAvailable: !!destination && !!workspace.shop && mail.emailAvailable, emailAlerts: mail.emailAlerts};
}

export function GET(req: NextRequest) {
  return withLiveWorkspace(req, async ({actor, read}) => json(await setup(actor.id, eligibleEmail(actor), await read())));
}

export function POST(req: NextRequest) {
  return withLiveWorkspace(req, async ({actor, update}) => {
    const {emailAlerts} = await body(req);
    const email = eligibleEmail(actor);
    if (typeof emailAlerts !== "boolean") throw new ApiError("Choose whether to receive missed-call emails.");
    const workspace = await update(state => {
      if (emailAlerts && (!state.shop || !inboundDestinationFor(actor.id) || !emailPreference(actor.id, email, state).emailAvailable)) {
        throw new ApiError("Ask your CallsWins administrator to finish setting up your shop’s email alerts.", 409);
      }
      setEmailPreference(actor.id, email, state, emailAlerts);
    });
    return json(await setup(actor.id, email, workspace));
  });
}
