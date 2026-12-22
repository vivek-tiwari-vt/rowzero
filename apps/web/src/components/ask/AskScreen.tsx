"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useMemo } from "react";
import { useWords } from "@/components/shell/useWords";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageColumn } from "@/components/ui/PageColumn";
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

const NO_KEY = "Writing a new screen needs a Nebius Token Factory key, which is not set. Whoever runs this RowZero can add it. The chart builder and the ready-made screens work without one.";

/** Ask for a screen. Keyed by business, so nothing carries over. */
export function AskScreen() {
  const { activeSlug } = useWorkspace();
  return <Ask key={activeSlug} slug={activeSlug} />;
}

function Ask({ slug }: { slug: string }) {
  const page = pageAt("/app/ask");
  const router = useRouter();
  const key = useSearchParams().get("screen");
  const words = useWords();
  const tools = useQueryTools(slug);
  const saved = useScreens(slug);
  const writer = useScreenWriter(slug);
  const { insights } = useInsights(slug);
  const { error: unopened } = useWorkspace();
  const { data: me } = useAccount();
  const why = useHealth().health?.nebius_token_factory.connected === false ? NO_KEY : null;
  const whyKeep = refusal(me, "add_data");
  const columns = useMemo(() => [...new Set(insights?.values.map((value) => value.column))], [insights]);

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
        if (!kept) return;
        writer.close();
        router.push(hrefOf(kept.id));
      }),
  });
  // A written screen has its own address, so Back, the menu and a shared link all mean what they say.
  const ask = (question: string, base?: Base) => {
    saved.save.reset();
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

    if (key && key !== "new") {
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
              {saved.screens || saved.error ? (
                <EmptyState
                  message={saved.error ? saved.error.detail : "That screen is not here. A saved screen is seen only by who saved it."}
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

    return (
      <PageColumn>
        <PageHeader title={page.name} question={page.question} />
        {unopened ? (
          <p className="text-base text-secondary">Nothing can be shown until this business can be opened.</p>
        ) : (
          <div className="flex flex-col gap-12">
            <AskBox label="What do you want to see?" action="Write the screen" placeholder="Which problems cost the most, and what would fix them?" why={why} onAsk={(question) => ask(question)} />
            <ChartBuilder tools={tools} columns={columns} hrefOf={hrefOf} />
            <PreparedScreens tools={tools} hrefOf={hrefOf} />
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
