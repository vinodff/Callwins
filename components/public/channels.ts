import { Layers3, PhoneIncoming, Zap } from "lucide-react";

export const channelLinks = [
  { href: "/product/instant-leads", title: "Instant leads", detail: "Follow up on new enquiries", icon: Zap },
  { href: "/product/campaigns", title: "Bulk campaigns", detail: "Call through a contact list", icon: Layers3 },
  { href: "/product/inbound", title: "Inbound calls", detail: "Answer incoming calls", icon: PhoneIncoming },
] as const;
