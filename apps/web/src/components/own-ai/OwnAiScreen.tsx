"use client";

import { useSearchParams } from "next/navigation";
import { useWords } from "@/components/shell/useWords";
import { useAccount } from "@/state/account";
import { useWorkspace } from "@/state/workspace";
import { DetailView } from "./DetailView";
import { ListView } from "./ListView";

/** Train your own AI: the list, or one of them as a path of questions. */
export function OwnAiScreen() {
  const { activeSlug, workspaces } = useWorkspace();
  const { data: me } = useAccount();
  const words = useWords();
  const id = useSearchParams().get("ai");
  const isStopped = workspaces.find((one) => one.slug === activeSlug)?.is_stopped ?? false;
  return id ? <DetailView key={id} id={id} slug={activeSlug} words={words} me={me} isStopped={isStopped} /> : <ListView key={activeSlug} slug={activeSlug} me={me} />;
}
