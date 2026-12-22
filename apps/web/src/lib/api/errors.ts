export class ApiError extends Error {
  status: number;
  detail: string;
  retryAfterS: number | null;

  constructor(status: number, detail: string, retryAfterS: number | null = null) {
    super(detail);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
    this.retryAfterS = retryAfterS;
  }
}

/** A 5xx without the API's JSON is the server in front answering for an API that did not: the same as not reached. */
export const isUnreached = (status: number, body: unknown): boolean => status >= 500 && body === null;

export type NoteTone = "neutral" | "warn" | "critical" | "safe";

/** What to tell the person about a failed call: a short title, the body, and how loud it is. */
export function describeError(error: Pick<ApiError, "status" | "detail" | "retryAfterS">): {
  title: string;
  body: string;
  tone: NoteTone;
} {
  const { status, detail, retryAfterS } = error;
  if (status === 429) {
    const wait = retryAfterS ? `Try again in ${retryAfterS} s.` : "Wait a moment, then try again.";
    return { title: "Rate limit reached", body: `${detail} ${wait}`, tone: "warn" };
  }
  // 503 is how the API reports a missing key or worker: expected in a demo, so it is not styled as a failure.
  if (status === 503) return { title: "Service unavailable", body: detail, tone: "warn" };
  if (status === 0) return { title: "The service cannot be reached", body: detail, tone: "critical" };
  if (status === 409) return { title: "Not allowed right now", body: detail, tone: "critical" };
  if (status === 422) return { title: "Check the input", body: detail, tone: "critical" };
  return { title: `Request failed (${status})`, body: detail, tone: "critical" };
}
