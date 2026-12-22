/** What teaching did: the score out of 100 before and after, when both were measured. */
export function learnt(result: { f1_before: number | null; f1_after: number | null; validation_rows: number; applies?: string | null }): string {
  const { f1_before: before, f1_after: after, validation_rows: rows } = result;
  // A trained model at work learns only when it is trained again, so there is no before and after yet.
  if (result.applies === "next_run") return "Saved as an example. It counts from the next training.";
  if (before === null || after === null) return "Saved as an example. The score was not measured.";
  return `Saved as an example. Score out of 100 on the rows it tries itself out on: ${Math.round(before * 100)} before, ${Math.round(after * 100)} after, over ${rows} checks.`;
}
