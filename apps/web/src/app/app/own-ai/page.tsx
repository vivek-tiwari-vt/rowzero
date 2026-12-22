import type { Metadata } from "next";
import { OwnAiScreen } from "@/components/own-ai/OwnAiScreen";
import { pageAt } from "@/lib/pages";

export const metadata: Metadata = { title: pageAt("/app/own-ai").name };

export default function Page() {
  return <OwnAiScreen />;
}
