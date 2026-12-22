import type { Metadata } from "next";
import { TeamScreen } from "@/components/team/TeamScreen";
import { pageAt } from "@/lib/pages";

export const metadata: Metadata = { title: pageAt("/app/team").name };

export default function Page() {
  return <TeamScreen />;
}
