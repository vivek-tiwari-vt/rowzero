import { SpanBar } from "@/components/charts/SpanRows";
import { Radio } from "@/components/ui/Radio";
import { Skeleton } from "@/components/ui/Skeleton";
import type { Estimate, HubModel } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { money } from "@/lib/own-ai/cost";
import { fitSentence, GPUS, LICENCE_SHORT, makerOf, sizeClass, sizeWords } from "@/lib/own-ai/words";

export interface Offered {
  name: string;
  /** Undefined while it is being read, null when Hugging Face has not said what it is. */
  model: HubModel | null | undefined;
}

interface Props {
  /** Read by screen readers as the name of the list. */
  label: string;
  rows: readonly Offered[];
  /** By name. Null while they are asked for. */
  estimates: Record<string, Estimate | null> | null;
  /** New prices are on their way. */
  isStale: boolean;
  /** The end of the one scale all the price bars share. */
  max: number;
  base: string | null;
  onPick: (name: string) => void;
}

const COLUMNS = "grid min-w-0 flex-1 gap-x-4 gap-y-1 lg:grid-cols-12";

/** The models to start from, side by side: size, licence, card and the price of training on one scale. */
export function ModelTable({ label, rows, estimates, isStale, max, base, onPick }: Props) {
  return (
    <div className="flex w-full flex-col">
      <div aria-hidden className="hidden gap-3 border-b py-2 text-micro font-medium text-muted lg:flex">
        <span className="w-4 shrink-0" />
        <span className={COLUMNS}>
          <span className="lg:col-span-3">Model</span>
          <span className="lg:col-span-2">Size</span>
          <span className="lg:col-span-2">Licence</span>
          <span className="lg:col-span-2">Smallest card</span>
          <span className="lg:col-span-3">To train</span>
        </span>
      </div>
      <ul aria-label={label} className="flex flex-col">
        {rows.map(({ name, model }) => {
          const price = estimates?.[name];
          const isPriced = price?.chosen;
          return (
            <li key={name} className="flex gap-3 border-b py-3 last:border-b-0">
              <span className="shrink-0">
                <Radio name="base-model" label={`Start from ${name}`} checked={name === base} disabled={model?.fit === "cannot"} onChange={() => onPick(name)} />
              </span>
              <div className={COLUMNS}>
                <div className="min-w-0 break-words lg:col-span-3">
                  {model === undefined ? <Skeleton className="my-1 max-w-menu" /> : <p className="text-base font-medium">{model ? `${sizeClass(model.weights).split(",")[0]}, by ${makerOf(name)}` : name}</p>}
                  {model !== null ? <p className="text-micro text-muted">{name}</p> : null}
                  {model && model.fit !== "ready" ? <p className="text-dense text-warn">{fitSentence(model)}</p> : null}
                </div>
                {model ? (
                  <>
                    <p className="num text-dense lg:col-span-2">
                      <span className="text-muted lg:sr-only">Size: </span>
                      {sizeWords(model.weights)}
                    </p>
                    <p className="min-w-0 break-words text-dense lg:col-span-2">
                      <span className="text-muted lg:sr-only">Licence: </span>
                      {LICENCE_SHORT[model.licence_use]}
                      {model.licence ? (
                        <a className="block text-micro text-accent-text underline" href={`https://huggingface.co/${name}`} rel="noreferrer" target="_blank">
                          {model.licence}
                        </a>
                      ) : (
                        <span className="block text-micro text-muted">None stated</span>
                      )}
                    </p>
                    <p className="text-dense lg:col-span-2">
                      <span className="text-muted lg:sr-only">Smallest card: </span>
                      {model.smallest_gpu ? GPUS[model.smallest_gpu] : <span className="text-muted">None fits</span>}
                    </p>
                    <div aria-busy={isStale} className={cn("num flex min-w-0 items-center gap-3 text-dense lg:col-span-3", isStale && "opacity-60")}>
                      {isPriced ? (
                        <>
                          <span aria-hidden className="min-w-0 flex-1">
                            <SpanBar low={price.low_usd} high={price.high_usd} max={max} />
                          </span>
                          <span className="shrink-0 whitespace-nowrap text-right font-medium">
                            <span className="font-normal text-muted lg:sr-only">To train: </span>
                            {money(price.low_usd)} to {money(price.high_usd)}
                          </span>
                        </>
                      ) : (
                        <span className="text-muted">{price === undefined && isStale && model.fit !== "cannot" ? "Working out the price…" : "No price"}</span>
                      )}
                    </div>
                  </>
                ) : model === undefined ? (
                  // The lines a read model takes: size, licence and its name, card, price.
                  <>
                    <span className="sr-only">Reading what it is…</span>
                    <Skeleton className="my-0.5 lg:col-span-2" />
                    <div className="flex flex-col gap-1 lg:col-span-2">
                      <Skeleton />
                      <Skeleton />
                    </div>
                    <Skeleton className="my-0.5 lg:col-span-2" />
                    <Skeleton className="my-0.5 lg:col-span-3" />
                  </>
                ) : (
                  <p className="text-dense text-muted lg:col-span-9">What it is could not be read from Hugging Face.</p>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
