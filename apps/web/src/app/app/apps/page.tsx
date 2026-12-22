import type { Metadata } from "next";
import { AppsScreen } from "@/components/apps/AppsScreen";
import { pageAt } from "@/lib/pages";

export const metadata: Metadata = { title: pageAt("/app/apps").name };

export default function Page() {
  return <AppsScreen />;
}
