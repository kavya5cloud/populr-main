import { Host_Grotesk } from "next/font/google";

// Self-hosted by Next at build time, so the home page's first paint waits on no other site.
export const host = Host_Grotesk({ subsets: ["latin", "latin-ext"], display: "swap", variable: "--font-host" });
