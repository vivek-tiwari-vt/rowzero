import type { Metadata } from "next";
import { BeingBuilt } from "@/components/shell/BeingBuilt";
import { pageAt } from "@/lib/pages";

export const metadata: Metadata = { title: pageAt("/app/apps").name };

export default function Page() {
  return <BeingBuilt path="/app/apps" />;
}
