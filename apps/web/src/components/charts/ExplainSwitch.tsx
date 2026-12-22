"use client";

import { Switch } from "@/components/ui/Switch";
import { useExplainAll } from "@/state/explain";

export function ExplainSwitch() {
  const [all, setAll] = useExplainAll();
  return (
    <Switch checked={all} onChange={setAll}>
      Explain every chart
    </Switch>
  );
}
