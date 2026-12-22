import type { Metadata } from "next";
import { ResultsScreen } from "@/components/results/ResultsScreen";
import { pageAt } from "@/lib/pages";

export const metadata: Metadata = { title: pageAt("/app/results").name };

export default function Page() {
  return <ResultsScreen />;
}
