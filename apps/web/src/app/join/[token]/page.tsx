import type { Metadata } from "next";
import { JoinScreen } from "@/components/auth/JoinScreen";

export const metadata: Metadata = { title: "Join a team" };

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <JoinScreen token={token} />;
}
