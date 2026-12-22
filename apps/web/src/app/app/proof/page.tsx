import type { Metadata } from "next";
import { ProofScreen } from "@/components/proof/ProofScreen";
import { pageAt } from "@/lib/pages";

export const metadata: Metadata = { title: pageAt("/app/proof").name };

export default function Page() {
  return <ProofScreen />;
}
