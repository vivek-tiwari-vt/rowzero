/** Said when a page that is being asked for again did not answer, beside what it showed last. */
export function Stale({ error }: { error: unknown }) {
  return error ? (
    <p className="text-dense text-warn" role="status">
      Could not refresh, trying again.
    </p>
  ) : null;
}
