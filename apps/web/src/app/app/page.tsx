import type { Metadata } from "next";
import { HomeScreen } from "@/components/home/HomeScreen";
import { pageAt } from "@/lib/pages";

export const metadata: Metadata = { title: pageAt("/app").name };

export default function Page() {
  return <HomeScreen />;
}
