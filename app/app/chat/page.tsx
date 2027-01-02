import type { Metadata } from "next";
import Chat from "./Chat";
import "../live/live.css";
import "./chat.css";

// One place to ask for anything. What is typed here gets done here.

export const metadata: Metadata = { title: "Chat", robots: { index: false, follow: false, nocache: true } };

export default function Page() {
  return <Chat />;
}
