import type { Metadata } from "next";
import { BuiltWith } from "@/components/site/BuiltWith";
import { FrontLive } from "@/components/site/FrontLive";
import { Proof } from "@/components/site/Proof";
import { siteMetadata } from "@/lib/site";

export const metadata: Metadata = siteMetadata("/");

export default function Page() {
  return (
    <FrontLive>
      <Proof />
      <BuiltWith />
    </FrontLive>
  );
}
