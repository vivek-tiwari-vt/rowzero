import type { Metadata } from "next";
import { AutomationsScreen } from "@/components/automations/AutomationsScreen";
import { pageAt } from "@/lib/pages";

export const metadata: Metadata = { title: pageAt("/app/automations").name };

export default function Page() {
  return <AutomationsScreen />;
}
