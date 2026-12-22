import { TrendChart, type TrendProps } from "./TrendChart";

export function StackedAreas(props: TrendProps) {
  return <TrendChart kind="stack" {...props} />;
}
