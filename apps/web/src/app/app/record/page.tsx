import type { Metadata } from "next";
import { RecordScreen } from "@/components/record/RecordScreen";
import { pageAt } from "@/lib/pages";

export const metadata: Metadata = { title: pageAt("/app/record").name };

export default function Page() {
  return <RecordScreen />;
}
