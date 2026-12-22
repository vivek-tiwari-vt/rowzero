import type { Metadata } from "next";
import { InboxScreen } from "@/components/inbox/InboxScreen";
import { pageAt } from "@/lib/pages";

export const metadata: Metadata = { title: pageAt("/app/inbox").name };

export default function Page() {
  return <InboxScreen />;
}
