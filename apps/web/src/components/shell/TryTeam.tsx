"use client";

import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { useTryTeam } from "@/hooks/useAuth";

/** One click into a fresh sample team, so roles can be tried without typing. */
export function TryTeam({ variant = "quiet" }: { variant?: "primary" | "quiet" }) {
  const router = useRouter();
  const tryTeam = useTryTeam();
  return (
    <div className="flex flex-col gap-2">
      <Button
        variant={variant}
        pending={tryTeam.pending}
        onClick={async () => {
          if (await tryTeam.run()) router.push("/app");
        }}
      >
        Try a ready-made team
      </Button>
      {tryTeam.error ? <ErrorNote error={tryTeam.error} /> : null}
    </div>
  );
}
