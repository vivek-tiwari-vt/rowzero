import type { Metadata } from "next";
import { AiPage } from "@/components/own-ai-page/AiPage";

export const metadata: Metadata = { title: "Ask this AI" };

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  return <AiPage slug={(await params).slug} />;
}
