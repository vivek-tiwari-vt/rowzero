import type { Metadata } from "next";
import { Suspense } from "react";
import { AskScreen } from "@/components/ask/AskScreen";
import { pageAt } from "@/lib/pages";

export const metadata: Metadata = { title: pageAt("/app/ask").name };

export default function Page() {
  return (
    <Suspense>
      <AskScreen />
    </Suspense>
  );
}
