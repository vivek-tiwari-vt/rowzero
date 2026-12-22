import type { Metadata } from "next";
import { AccountScreen } from "@/components/account/AccountScreen";
import { pageAt } from "@/lib/pages";

export const metadata: Metadata = { title: pageAt("/app/account").name };

export default function Page() {
  return <AccountScreen />;
}
