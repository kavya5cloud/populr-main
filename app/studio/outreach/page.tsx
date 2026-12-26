import type { Metadata } from "next";
import Outreach from "./Outreach";

export const metadata: Metadata = { title: "Cold email" };

export default function Page() {
  return <Outreach />;
}
