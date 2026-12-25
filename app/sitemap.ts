import type { MetadataRoute } from "next";
import { flows, guides, industries, languages } from "../lib/catalog";
import { canonicalPath, pages, publicOrigin } from "../lib/public-paths";

export default function sitemap():MetadataRoute.Sitemap {
  const paths=[
    "","site-visit-demo",...Object.keys(pages),
    ...Object.keys(flows).map(key=>"product/"+key),
    ...guides.map(guide=>"resources/"+guide.slug),
    ...industries.map(([key])=>"industries/"+key),
    ...languages.map(([name])=>"languages/"+name.toLowerCase()),
  ];
  return [...new Set(paths.map(canonicalPath))].map(path=>({url:publicOrigin+path}));
}
