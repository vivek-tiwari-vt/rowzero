import type { Metadata } from "next";
import { SignUpScreen } from "@/components/auth/SignUpScreen";

export const metadata: Metadata = { title: "Create an account" };

export default function Page() {
  return <SignUpScreen />;
}
