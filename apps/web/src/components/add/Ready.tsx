"use client";

import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import type { ApiError } from "@/lib/api/errors";
import type { WorkspaceCreated } from "@/lib/api/types";
import { readyText } from "@/lib/connectDraft";
import { withBusiness } from "@/lib/pages";

/** The end of the way: what was made, and where to see it work. */
export function Ready({ created, startError }: { created: WorkspaceCreated; startError: ApiError | null }) {
  const router = useRouter();
  const { workspace } = created;
  return (
    <div className="flex flex-col items-start gap-4">
      <p role="status" className="max-w-prose text-pretty text-base text-primary">
        {readyText(created, !startError)}
      </p>
      {startError ? <ErrorNote error={startError} /> : null}
      <Button variant="primary" onClick={() => router.push(withBusiness("/app/orders", workspace.slug))}>
        Open your orders
      </Button>
    </div>
  );
}
