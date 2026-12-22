import { SAMPLE_TABLES, type SampleTable } from "@/lib/connectDraftSamples";

/** The tables a visitor without a file can take, each with a picture of its first rows. */
export function SampleTables({ disabled, onPick }: { disabled: boolean; onPick: (sample: SampleTable) => void }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-base font-medium text-primary">No file at hand? Take one of these</p>
      <ul className="grid gap-4 md:grid-cols-2">
        {SAMPLE_TABLES.map((sample) => (
          <li key={sample.path} className="min-w-0">
            <button type="button" disabled={disabled} onClick={() => onPick(sample)} className="group press flex w-full flex-col items-start gap-2 text-left disabled:cursor-not-allowed">
              <span aria-hidden className="grid w-full grid-cols-4 gap-x-2 gap-y-1 rounded-md border bg-panel p-3 text-micro group-hover:border-strong">
                {[sample.head.map((name) => name.replaceAll("_", " ")), ...sample.rows].flatMap((row, at) =>
                  row.map((cell, column) => (
                    <span key={`${at} ${column}`} className={at ? "truncate text-secondary" : "truncate border-b pb-1 font-medium text-secondary"}>
                      {cell}
                    </span>
                  )),
                )}
              </span>
              <span className="text-base font-medium text-primary">{sample.name}</span>
              <span className="text-dense text-secondary">{sample.asks}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
