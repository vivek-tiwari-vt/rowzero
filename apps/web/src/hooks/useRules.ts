import { useEffect, useRef, useState } from "react";
import { addAutomation, changeAutomation, listAutomations, orderAutomations, removeAutomation, setStop, tryAutomation, updatePolicy } from "@/lib/api/client";
import type { AutomationCreate, AutomationPreview, AutomationRule, AutomationTry, PolicyUpdate } from "@/lib/api/types";
import { useAction } from "./useAction";
import { useLoad } from "./useLoad";
import { useReloadOn } from "./useRecord";
import { useLater } from "./useWorkspaceStream";

/** What the last change can be taken back with. */
export interface Undo {
  said: string;
  /** The pressed button went with its rule, so the focus moves to "Undo". */
  takesFocus?: boolean;
  run: () => Promise<unknown>;
}

/** The rules of `slug`, saved as they are changed. `signal` asks again, for how many orders each decided. */
export function useRules(slug: string, signal: string) {
  const load = useLoad(async () => ({ slug, rules: await listAutomations(slug) }), slug);
  const { reload, set } = load;
  useReloadOn(signal, reload, 5000);
  const rules = load.data?.slug === slug ? load.data.rules : null;
  const [undo, setUndo] = useState<Undo | null>(null);
  const put = (next: AutomationRule[]) => set({ slug, rules: next });

  const save = useAction(async (body: AutomationCreate, id: string | null) => {
    await (id ? changeAutomation(id, body) : addAutomation(slug, body));
    setUndo(null);
    await reload();
    return true;
  });
  const act = useAction(async (change: () => Promise<unknown>) => {
    try {
      await change();
    } finally {
      await reload();
    }
  });

  const enable = (rule: AutomationRule, is_enabled: boolean) => act.run(() => changeAutomation(rule.id, { is_enabled }));

  const order = (ids: string[]) => {
    if (!rules) return;
    const before = rules.map((rule) => rule.id);
    if (ids.join() === before.join()) return;
    // Shown at once; the reload after it puts back what the server has.
    put(ids.flatMap((id) => rules.find((rule) => rule.id === id) ?? []));
    void act.run(async () => {
      await orderAutomations(slug, ids);
      setUndo({ said: "New order saved.", run: () => orderAutomations(slug, before) });
    });
  };

  const remove = (rule: AutomationRule) => {
    const place = (rules ?? []).findIndex((other) => other.id === rule.id);
    void act.run(async () => {
      await removeAutomation(rule.id);
      setUndo({
        said: "Rule removed.",
        takesFocus: true,
        // The API has no way to restore a rule: it is added again and moved back, and its count starts over.
        run: async () => {
          const added = await addAutomation(slug, { conditions: rule.conditions, outcome: rule.outcome, is_enabled: rule.is_enabled });
          const ids = (await listAutomations(slug)).map((other) => other.id).filter((id) => id !== added.id);
          ids.splice(place, 0, added.id);
          await orderAutomations(slug, ids);
        },
      });
    });
  };

  const takeBack = () => {
    const held = undo;
    if (!held) return;
    setUndo(null);
    void act.run(held.run);
  };

  return { rules, error: load.error, reload, save, act, enable, order, remove, undo, takeBack };
}

/** "Try it on past orders", by itself 600 ms after the last change. Only the newest answer is kept. */
export function useRuleTry(slug: string, body: AutomationTry) {
  const key = JSON.stringify(body);
  const ask = useAction((asked: string) => tryAutomation(slug, JSON.parse(asked) as AutomationTry));
  const later = useLater();
  const newest = useRef(key);
  const [held, setHeld] = useState<{ asked: string; preview: AutomationPreview } | null>(null);
  const { run } = ask;
  useEffect(() => {
    newest.current = key;
    later(600, () => void run(key).then((preview) => preview && newest.current === key && setHeld({ asked: key, preview })));
  }, [key, later, run]);
  // The outcome the held figures were asked for, so an old answer is never put in the new choice's words.
  const outcome = held ? (JSON.parse(held.asked) as AutomationTry).outcome : null;
  return { preview: held?.preview ?? null, outcome, isStale: held?.asked !== key, error: ask.error };
}

/** How much it may do alone. `after` reads the business again. */
export function useSaveMode(slug: string, after: () => Promise<unknown>) {
  return useAction(async (body: PolicyUpdate) => {
    await updatePolicy(slug, body);
    await after();
    return true;
  });
}

/** Stops everything, or releases the stop. */
export function useSetStop(slug: string, after: () => Promise<unknown>) {
  return useAction(async (isStopped: boolean) => {
    await setStop(slug, isStopped);
    await after();
  });
}
