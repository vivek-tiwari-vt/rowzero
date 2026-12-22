"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { useWords } from "@/components/shell/useWords";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageColumn } from "@/components/ui/PageColumn";
import { LoadError } from "@/components/ui/LoadError";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { useFocusHeading } from "@/hooks/useFocusHeading";
import { useInsights } from "@/hooks/useInsights";
import { useQueryTools } from "@/hooks/useQueryTools";
import { useScreens } from "@/hooks/useScreens";
import { useScreenWriter } from "@/hooks/useScreenWriter";
import type { ScreenCreate } from "@/lib/api/types";
import { columnName } from "@/lib/labels";
import { pageAt, withBusiness } from "@/lib/pages";
import { refusal } from "@/lib/roles";
import type { Base } from "@/lib/screens/draft";
import { builtFrom, PREPARED, programFor, titleOf } from "@/lib/screens/programs";
import { useAccount } from "@/state/account";
import { useHealth } from "@/state/health";
import { useWorkspace } from "@/state/workspace";
import { AskBox } from "./AskBox";
import { ChartBuilder } from "./ChartBuilder";
import { OpenScreen } from "./OpenScreen";
import { PreparedScreens } from "./PreparedScreens";
import { SavedScreens } from "./SavedScreens";

const NO_KEY = "Writing a new screen is off until whoever runs this RowZero adds a Nebius Token Factory key.";

/** Ask for a screen. Keyed by business, so nothing carries over. */
export function AskScreen() {
  const { activeSlug } = useWorkspace();
  return <Ask key={activeSlug} slug={activeSlug} />;
}

function Ask({ slug }: { slug: string }) {
  const page = pageAt("/app/ask");
  const router = useRouter();
  const pathname = usePathname();
  const key = useSearchParams().get("screen");
  const words = useWords();
  const tools = useQueryTools(slug);
  const saved = useScreens(slug);
  const writer = useScreenWriter(slug);
  const { insights } = useInsights(slug);
  const { error: unopened } = useWorkspace();
  const { data: me } = useAccount();
  const { health, loading: isAsking } = useHealth();
  const why = health?.nebius_token_factory.connected === false ? NO_KEY : null;
  const whyKeep = refusal(me, "add_data");
  const columns = useMemo(() => (insights ? [...new Set(insights.values.map((value) => value.column))] : null), [insights]);

  const home = withBusiness(page.path, slug);
  const hrefOf = (screen: string) => withBusiness(`${page.path}?screen=${encodeURIComponent(screen)}`, slug);
  const close = () => {
    writer.close();
    saved.save.reset();
    router.push(home);
  };
  const save = (screen: ScreenCreate) => ({
    pending: saved.save.pending,
    why: whyKeep,
    run: () =>
      void saved.save.run(screen).then((kept) => {
        // The person may have gone elsewhere while it was saved: then the page stays where they are.
        const now = new URL(window.location.href);
        if (!kept || now.pathname !== pathname || now.searchParams.get("screen") !== key) return;
        writer.close();
        // Saved, `?screen=new` is nothing: Back must not lead to it.
        router[key === "new" ? "replace" : "push"](hrefOf(kept.id));
      }),
  });
  // True when `?screen=new` is reached with no screen written: a reload, a shared link, or Back after closing.
  // Not worked out from the draft alone, which close and save drop before the address has moved.
  const [seen, setSeen] = useState(key);
  const [isLost, setLost] = useState(key === "new");
  if (seen !== key) {
    setSeen(key);
    setLost(key === "new" && !writer.draft);
  }
  // A written screen has its own address, so Back, the menu and a shared link all mean what they say.
  const ask = (question: string, base?: Base) => {
    saved.save.reset();
    setLost(false);
    void writer.write(question, base);
    if (key !== "new") router.push(hrefOf("new"));
  };

  const draft = key === "new" ? writer.draft : null;
  const top = useFocusHeading<HTMLDivElement>(`${key}|${draft?.change ?? ""}|${draft?.question ?? ""}`);
  const said = !draft ? "" : draft.isWriting ? "Writing the screen" : draft.error ? "" : "The screen is ready";

  const view = () => {
    if (draft) {
      return (
        <PageColumn>
          <OpenScreen
            key="new"
            title={draft.title}
            question={draft.question}
            change={draft.change}
            program={draft.program}
            tools={tools}
            isWriting={draft.isWriting}
            error={draft.error ?? saved.save.error}
            // A screen that was not finished is not offered to keep.
            save={draft.isWhole && draft.source ? { ...save({ title: draft.title, question: draft.question, program: draft.program, source: draft.source }), isNext: true } : null}
            whyNoWriting={why}
            onChange={(wanted) => ask(wanted, draft)}
            onClose={close}
          />
        </PageColumn>
      );
    }

    if (key && (key !== "new" || isLost)) {
      const ready = PREPARED.find((screen) => screen.key === key);
      const built = builtFrom(key);
      const kept = saved.screens?.find((screen) => screen.id === key);
      const builtName = built ? titleOf(built, columnName(words, built.column)) : "";
      const screen: ScreenCreate | undefined = ready
        ? { title: ready.name, question: ready.question, program: ready.program, source: "example" }
        : built
          ? { title: builtName, question: "Built with the chart builder.", program: programFor(built, columnName(words, built.column)), source: "built" }
          : kept;
      return (
        <PageColumn>
          {screen ? (
            <OpenScreen
              key={key}
              title={screen.title}
              question={screen.question}
              program={screen.program}
              tools={tools}
              error={saved.save.error}
              save={kept ? null : save(screen)}
              whyNoWriting={why}
              onChange={(wanted) => ask(wanted, { ...screen, source: kept ? null : screen.source })}
              onClose={close}
            />
          ) : (
            <>
              <PageHeader title={page.name} question={page.question} />
              {saved.error && key !== "new" ? (
                <LoadError error={saved.error} onRetry={saved.reload} />
              ) : saved.screens || key === "new" ? (
                <EmptyState
                  message={key === "new" ? "A written screen is kept only once it is saved. Ask again to have it written." : "That screen is not here. A saved screen is seen only by who saved it."}
                  action={
                    <Button variant="quiet" onClick={close}>
                      See all screens
                    </Button>
                  }
                />
              ) : (
                <Skeleton className="h-band" />
              )}
            </>
          )}
        </PageColumn>
      );
    }

    const box = <AskBox key="ask" label="What do you want to see?" action="Write the screen" placeholder="Which problems cost the most, and what would fix them?" why={why} onAsk={(question) => ask(question)} />;
    return (
      <PageColumn>
        <PageHeader title={page.name} question={page.question} />
        {unopened ? (
          <p className="text-base text-secondary">Nothing can be shown until this business can be opened.</p>
        ) : isAsking ? (
          // Where the box stands depends on the key, so nothing is placed before that is known.
          <Skeleton className="h-band" />
        ) : (
          <div className="flex flex-col gap-12">
            {/* What works without a key comes first when there is none. */}
            {why ? null : box}
            <ChartBuilder tools={tools} columns={columns} hrefOf={hrefOf} />
            <PreparedScreens tools={tools} hrefOf={hrefOf} />
            {why ? box : null}
            <SavedScreens saved={saved} why={whyKeep} hrefOf={hrefOf} />
          </div>
        )}
      </PageColumn>
    );
  };

  return (
    <div ref={top}>
      {view()}
      {/* Mounted for every view: a status that appears with its words already in it is often not read out. */}
      <p role="status" className="sr-only">
        {said}
      </p>
    </div>
  );
}
