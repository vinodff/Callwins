import type { NextConfig } from "next";

const config: NextConfig = {
  devIndicators: false,
  poweredByHeader: false,
  turbopack: {root:__dirname},
  ...(process.env.TAALPOST_E2E === "1" ? {distDir:".next-test"} : {}),
};
export default config;
