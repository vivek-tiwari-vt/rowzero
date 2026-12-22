import type { Metadata } from "next";
import { SiteFrame } from "@/components/site/SiteFrame";
import { ButtonLink } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/PageHeader";

export const metadata: Metadata = { title: "Page not found", description: "There is no page at this address." };

export default function NotFound() {
  return (
    <SiteFrame>
      <div className="flex flex-col items-start gap-4">
        <PageHeader title="Page not found" question="There is no page at this address." />
        <ButtonLink href="/">Go to the front page</ButtonLink>
      </div>
    </SiteFrame>
  );
}
