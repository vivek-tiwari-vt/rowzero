import { describeError, type ApiError } from "@/lib/api/errors";
import { Note } from "./Note";

/** Renders a failed call. 429 shows the wait; 503 shows the API's own message, in warn, not as a failure. */
export function ErrorNote({ error }: { error: Pick<ApiError, "status" | "detail" | "retryAfterS"> }) {
  const { title, body, tone } = describeError(error);
  return (
    <Note tone={tone} title={title} role="alert">
      {body}
    </Note>
  );
}
