/** What teaching did: the score out of 100 before and after, when both were measured. */
export function learnt(result: { f1_before: number | null; f1_after: number | null; validation_rows: number }): string {
  const { f1_before: before, f1_after: after, validation_rows: rows } = result;
  if (before === null || after === null) return "Saved as an example. The score was not measured.";
  return `Saved as an example. Score out of 100 on the final exam: ${Math.round(before * 100)} before, ${Math.round(after * 100)} after, over ${rows} checks.`;
}
