import type { Metadata } from "next";
import { AddScreen } from "@/components/add/AddScreen";
import { pageAt } from "@/lib/pages";

export const metadata: Metadata = { title: pageAt("/app/add").name };

export default function Page() {
  return <AddScreen />;
}
