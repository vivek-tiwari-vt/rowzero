import type { ChartWords } from "@/lib/charts";

export function Explanation({ words }: { words: ChartWords }) {
  return (
    <div className="flex flex-col gap-2 text-pretty pt-2 text-dense text-secondary">
      <p>{words.howToRead}</p>
      <p>{words.source}</p>
    </div>
  );
}
