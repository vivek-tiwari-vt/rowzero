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
import { SquaresSample } from "@/components/charts/samples/SquaresSample";
import { SplitBarSample } from "@/components/charts/samples/SplitBarSample";
import { WaterfallSample } from "@/components/charts/samples/WaterfallSample";
import { SlopeSample } from "@/components/charts/samples/SlopeSample";
import { StripSample } from "@/components/charts/samples/StripSample";
import { FlowSample } from "@/components/charts/samples/FlowSample";
import { TreemapSample } from "@/components/charts/samples/TreemapSample";
import { BubblesSample } from "@/components/charts/samples/BubblesSample";
import { LimitDotsSample } from "@/components/charts/samples/LimitDotsSample";
import { HonestyLineSample } from "@/components/charts/samples/HonestyLineSample";
import { StepTimelineSample } from "@/components/charts/samples/StepTimelineSample";
import { UptimeBarsSample } from "@/components/charts/samples/UptimeBarsSample";
import { EventStripSample } from "@/components/charts/samples/EventStripSample";
import { DotMapSample } from "@/components/charts/samples/DotMapSample";
import { ShapePairSample } from "@/components/charts/samples/ShapePairSample";
import { ScoreLadderSample } from "@/components/charts/samples/ScoreLadderSample";
import { HardCases } from "@/components/charts/samples/HardCases";
import { FlowGraphSample } from "@/components/charts/samples/FlowGraphSample";
import { SpendSample } from "@/components/charts/samples/SpendSample";
import { LiveLineSample } from "@/components/charts/samples/LiveLineSample";
import { MotionSample } from "@/components/charts/samples/MotionSample";
import { StepPathSample } from "@/components/charts/samples/StepPathSample";
import { ExplainSwitch } from "@/components/charts/ExplainSwitch";
import { ThemeToggle } from "@/components/shell/ThemeToggle";
import { ControlsSample } from "@/components/ui/ControlsSample";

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
        <MotionSample />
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
        <SquaresSample />
        <WaterfallSample />
        <SplitBarSample />
        <SlopeSample />
        <StripSample />
        <FlowSample />
        <TreemapSample />
        <BubblesSample />
        <LimitDotsSample />
        <HonestyLineSample />
        <StepTimelineSample />
        <UptimeBarsSample />
        <EventStripSample />
        <DotMapSample />
        <ShapePairSample />
        <ScoreLadderSample />
        <SpendSample />
        <FlowGraphSample />
        <HardCases />
        <LiveLineSample />
        <StepPathSample />
      </div>
      <ControlsSample />
    </div>
  );
}
