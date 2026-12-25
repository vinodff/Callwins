export const publicOrigin=new URL(process.env.TAALPOST_PUBLIC_ORIGIN || "https://callwins.live").origin;

export const pages:Record<string,string>={
  voices:"Voice library",pricing:"Pricing",industries:"Industry templates",languages:"Languages",
  resources:"Resource library",docs:"Developer guide",api:"Developer guide",contact:"Contact",
  "partners/apply":"Partner application",partners:"Partners",agency:"Agency services",
  glossary:"Glossary",compare:"Compare calling workflows",blog:"Guides",privacy:"Privacy notice",
  terms:"Terms of use",refunds:"Billing & refunds","free-ai-voice-agent":"Try a voice agent",
};

export function canonicalPath(path:string) {
  if (path==="api") return "/docs";
  if (path==="blog") return "/resources";
  if (path==="agency") return "/partners";
  return "/"+path;
}
