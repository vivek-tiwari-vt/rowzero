import { Button } from "@/components/ui/Button";

/** A public page stands without the API: one line where the figures would be. */
export function NoFigures({ onRetry }: { onRetry: () => unknown }) {
  return (
    <div role="status" className="flex flex-wrap items-center gap-2">
      <p className="text-base text-secondary">These figures cannot be read right now.</p>
      <Button onClick={() => void onRetry()}>Try again</Button>
    </div>
  );
}
