import { approveDecision, declineDecision, submitFeedback } from "@/lib/api/client";
import { useStream } from "@/state/stream";
import { useWorkspace } from "@/state/workspace";
import { useAction } from "./useAction";

/** Approve, decline and teach. Each resolves with null when it failed; `error` then holds the server's sentence. */
export function useAnswer() {
  const { replaceDecision } = useStream();
  const { refreshWorkspaces } = useWorkspace();
  const answer = useAction(async (id: string, approve: boolean) => {
    const decision = await (approve ? approveDecision(id) : declineDecision(id));
    replaceDecision(decision);
    void refreshWorkspaces();
    return decision;
  });
  const teach = useAction((id: string, label: string) => submitFeedback(id, { corrected_label: label }));
  return { answer, teach };
}
