import { answerNews, listNews, lookUp } from "@/lib/api/client";
import { useAction } from "./useAction";
import { useLoad } from "./useLoad";
import { useReloadOn } from "./useRecord";

/** The official pages found about one business's problems, and the answer to the rule each offers. */
export function useNews(slug: string, signal: string) {
  const news = useLoad(() => listNews(slug), slug);
  useReloadOn(signal, news.reload, 2000);
  const answer = useAction(async (id: string, how: "accept" | "refuse") => {
    try {
      await answerNews(slug, id, how);
    } finally {
      // A 409 means somebody else answered, which the list then shows.
      await news.reload();
    }
  });
  return { news, answer };
}

/** Searches official sites about one order's problem, only when asked. */
export const useLookup = () => useAction(lookUp);
