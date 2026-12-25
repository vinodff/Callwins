import type { Metadata } from "next";
import { publicOrigin } from "../lib/public-paths";
import { Analytics } from "@vercel/analytics/next";
import "@fontsource-variable/dm-sans";
import "@fontsource/instrument-serif/latin-400.css";
import "@fontsource/instrument-serif/latin-400-italic.css";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase:new URL(publicOrigin),
  title: { default: "CallWins · AI voice agents for Indian business", template: "%s · CallWins" },
  description: "Design multilingual voice agents, organise calling campaigns, and review every conversation in one workspace.",
  // favicon.svg in the same folder wraps a 1.3 MB raster, so it is deliberately not linked.
  icons: {
    icon: [
      { url: "/favicon/favicon.ico", sizes: "any" },
      { url: "/favicon/favicon-96x96.png", type: "image/png", sizes: "96x96" },
    ],
    apple: { url: "/favicon/apple-touch-icon.png", sizes: "180x180" },
  },
  manifest: "/favicon/site.webmanifest",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body>
        {children}
        <Analytics />
      </body>
    </html>
  );
}
