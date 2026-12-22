import type { Metadata } from "next";
import { Article } from "@/components/site/Article";
import { Status } from "@/components/site/Status";
import { siteMetadata } from "@/lib/site";

export const metadata: Metadata = siteMetadata("/status");

export default function Page() {
  return (
    <Article path="/status">
      <noscript>
        <p className="text-base text-secondary">The state of each part is read live and needs JavaScript.</p>
      </noscript>
      <div className="needs-script">
        <Status />
      </div>
    </Article>
  );
}
