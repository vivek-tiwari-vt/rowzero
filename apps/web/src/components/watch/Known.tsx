/** One line for each step reached, so what came before stays readable. */
export function Known({ lines }: { lines: readonly { step: string; said: string }[] }) {
  return (
    <ol className="flex flex-col">
      {lines.map((line) => (
        <li key={line.step} className="border-t py-2">
          <p className="text-micro text-muted">{line.step}</p>
          <p className="break-words text-dense">{line.said}</p>
        </li>
      ))}
    </ol>
  );
}
