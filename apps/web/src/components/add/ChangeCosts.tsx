import { Input } from "@/components/ui/Input";
import { costOf, type Action, type Draft } from "@/lib/connectDraft";
import { AddOption } from "./AddOption";

/** What it costs to change each marked column to each of its choices. */
export function ChangeCosts({ draft, dispatch }: { draft: Draft; dispatch: (action: Action) => void }) {
  const marked = Object.entries(draft.levers);
  if (!marked.length) return null;
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-base font-semibold text-primary">What each change costs</h3>
      <p className="max-w-prose text-dense text-secondary">In dollars, per row. Leave a box empty if it costs nothing.</p>
      <div className="grid gap-6 md:grid-cols-2">
        {marked.map(([name, options]) => {
          const column = draft.columns.find((item) => item.name === name);
          return (
            <fieldset key={name} className="flex min-w-0 flex-col gap-2">
              <legend className="break-words text-base font-medium text-primary">{name}</legend>
              {options.map((option) => (
                <label key={String(option.value)} className="flex items-center justify-between gap-4 text-base text-secondary">
                  <span className="min-w-0 break-words">{String(option.value)}</span>
                  <Input
                    aria-label={`Cost of changing ${name} to ${option.value}, in dollars`}
                    aria-invalid={costOf(option.cost) === null || undefined}
                    inputMode="decimal"
                    placeholder="$0"
                    className="num w-badge text-right"
                    value={option.cost}
                    onChange={(event) => dispatch({ type: "cost", column: name, value: option.value, text: event.target.value })}
                  />
                </label>
              ))}
              {draft.kind === "image" && column ? <AddOption column={column} onAdd={(value) => dispatch({ type: "option", column: name, value })} /> : null}
            </fieldset>
          );
        })}
      </div>
    </div>
  );
}
