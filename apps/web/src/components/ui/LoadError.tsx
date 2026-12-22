import type { ComponentProps } from "react";
import { Button } from "./Button";
import { ErrorNote } from "./ErrorNote";

/** A load that failed, where its content would be, with another try. */
export function LoadError({ error, onRetry }: { error: ComponentProps<typeof ErrorNote>["error"]; onRetry: () => unknown }) {
  return (
    <div className="flex flex-col items-start gap-2">
      <ErrorNote error={error} />
      <Button variant="quiet" onClick={() => void onRetry()}>
        Try again
      </Button>
    </div>
  );
}
