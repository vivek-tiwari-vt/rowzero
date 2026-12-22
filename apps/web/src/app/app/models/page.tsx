import type { Metadata } from "next";
import { ModelsScreen } from "@/components/models/ModelsScreen";
import { pageAt } from "@/lib/pages";

export const metadata: Metadata = { title: pageAt("/app/models").name };

export default function Page() {
  return <ModelsScreen />;
}
