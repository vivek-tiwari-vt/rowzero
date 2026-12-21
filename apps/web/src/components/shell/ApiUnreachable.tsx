import { Button } from "@/components/ui/Button";
import { API_BASE } from "@/lib/api/url";

/** Shown in place of the screen when the first request fails or the stream cannot connect. The shell around it stays. */
export function ApiUnreachable({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="mx-auto flex w-full max-w-modal flex-col gap-3 p-4 pt-8">
      <section className="flex flex-col gap-3 rounded-lg border bg-panel p-3 shadow-tile">
        <h1 className="text-title font-semibold text-primary">The API is not reachable</h1>
        <p className="text-base text-secondary">
          Tried <span className="break-all font-mono text-dense text-primary">{API_BASE}</span>
        </p>
        <p className="text-base text-secondary">
          Start the stack with <span className="font-mono text-dense text-primary">make dev</span>.
        </p>
        <div>
          <Button variant="primary" onClick={onRetry}>
            Retry
          </Button>
        </div>
      </section>
    </div>
  );
}
