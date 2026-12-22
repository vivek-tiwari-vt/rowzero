"use client";

import { Button } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/PageHeader";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <div className="flex flex-col items-start gap-4">
      <PageHeader title="Something broke" question="This page could not be shown. Nothing you decided is lost." />
      <Button variant="quiet" onClick={reset}>
        Try again
      </Button>
    </div>
  );
}
