import { build } from "esbuild";

await build({
  entryPoints: ["supabase/functions/shop-incoming/main.mjs"],
  outfile: "supabase/functions/shop-incoming/inbound.generated.js",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "es2022",
  banner: {js: 'import process from "node:process"; import { Buffer } from "node:buffer";'},
});
