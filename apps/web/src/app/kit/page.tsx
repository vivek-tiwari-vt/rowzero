import { notFound } from "next/navigation";
import { AreaTrendSample } from "@/components/charts/samples/AreaTrendSample";
import { BarRowsSample } from "@/components/charts/samples/BarRowsSample";
import { FigureTileSample } from "@/components/charts/samples/FigureTileSample";
import { HeatmapSample } from "@/components/charts/samples/HeatmapSample";
import { HistogramSample } from "@/components/charts/samples/HistogramSample";
import { LineTrendSample } from "@/components/charts/samples/LineTrendSample";
import { MiniTrendsSample } from "@/components/charts/samples/MiniTrendsSample";
import { RangeBarSample } from "@/components/charts/samples/RangeBarSample";
import { RingSample } from "@/components/charts/samples/RingSample";
import { StackedAreasSample } from "@/components/charts/samples/StackedAreasSample";
import { ExplainSwitch } from "@/components/charts/ExplainSwitch";
import { ThemeToggle } from "@/components/shell/ThemeToggle";

/** Every chart of the kit with sample data. Not part of the product: it does not exist in production. */
export default function KitPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <div className="mx-auto flex w-full max-w-page flex-col gap-6 p-4 md:p-8">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-hero font-medium">Chart kit</h1>
          <p className="text-dense text-secondary">Everything on this page is made-up sample data.</p>
        </div>
        <div className="flex items-center gap-4">
          <ExplainSwitch />
          <ThemeToggle />
        </div>
      </header>
      <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2">
        <FigureTileSample />
        <BarRowsSample />
        <AreaTrendSample />
        <LineTrendSample />
        <StackedAreasSample />
        <HeatmapSample />
        <HistogramSample />
        <MiniTrendsSample />
        <RangeBarSample />
        <RingSample />
      </div>
    </div>
  );
}
