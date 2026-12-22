import { webUrl } from "@/lib/apps/apps";
import type { NewsFind } from "@/lib/api/types";
import { day } from "@/lib/when";

/** A page that was found, in its own words: plain text only, with where and when. */
export function FindQuote({ find }: { find: NewsFind }) {
  const url = webUrl(find.url);
  return (
    <figure className="flex flex-col gap-1">
      <blockquote className="border-l-2 border-strong pl-3 text-base text-primary">
        <p className="break-words">{find.quote}</p>
      </blockquote>
      <figcaption className="break-words text-dense text-muted">
        {find.site}, {day(find.published_at)}.{" "}
        {url ? (
          <a href={url} target="_blank" rel="noreferrer" className="hit text-accent-text hover:underline">
            Open the page
          </a>
        ) : null}
      </figcaption>
    </figure>
  );
}
