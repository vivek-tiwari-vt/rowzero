/** The query as it was run: text from a machine, for engineers. */
export function QueryText({ sql }: { sql: string }) {
  return <pre className="whitespace-pre-wrap break-words rounded-md bg-subtle p-3 font-mono text-dense text-secondary">{sql}</pre>;
}
