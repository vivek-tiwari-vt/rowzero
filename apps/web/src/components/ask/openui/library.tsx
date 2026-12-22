"use client";

import { createLibrary, defineComponent, type ComponentRenderProps } from "@openuidev/react-lang";
import { useContext, type ReactNode } from "react";
import type { z } from "zod/v4";
import { CardRow } from "@/components/ui/CardRow";
import { Section } from "@/components/ui/Section";
import { CHART_HEIGHT } from "@/lib/charts";
import type { Row } from "@/lib/screens/rows";
import { Mode } from "./mode";
import { PIECES, type PieceName, type Props } from "./pieces";
import { BarsChart } from "./pieces/BarsPiece";
import { ChoicePiece } from "./pieces/ChoicePiece";
import { DotsPiece } from "./pieces/DotsPiece";
import { FigurePiece } from "./pieces/FigurePiece";
import { HeatPiece } from "./pieces/HeatPiece";
import { OrderListPiece } from "./pieces/OrderListPiece";
import { RingChart } from "./pieces/RingChart";
import { SpreadPiece } from "./pieces/SpreadPiece";
import { TablePiece } from "./pieces/TablePiece";
import { TrendPiece } from "./pieces/TrendPiece";

type Render<Name extends PieceName> = (given: ComponentRenderProps<Props<Name>>) => ReactNode;

const piece = <Name extends PieceName>(name: Name, component: Render<Name>) => defineComponent({ name, ...(PIECES[name] as { props: z.ZodObject; description: string }), component: component as never });

/** `Bars(title, rows)` and its like. */
const chart = (name: "Bars" | "Ring" | "Trend" | "HeatGrid" | "Dots" | "Spread" | "Table" | "OrderList", Chart: (given: { title: string; rows: readonly Row[] }) => ReactNode) =>
  piece(name, ({ props }) => <Chart title={props.title} rows={(props.rows ?? []) as Row[]} />);

/** Charts side by side are drawn at one height. */
function SideBySide({ columns, children }: { columns: 2 | 3; children: ReactNode }) {
  const mode = useContext(Mode);
  return (
    <Mode.Provider value={{ ...mode, height: CHART_HEIGHT.mid }}>
      <CardRow columns={columns}>{children}</CardRow>
    </Mode.Provider>
  );
}

const isSection = (child: unknown) => (child as { typeName?: string } | null)?.typeName === "Section";

export const library = createLibrary({
  root: "Screen",
  components: [
    // Named sections stand further apart than the pieces inside one.
    piece("Screen", ({ props, renderNode }) => <div className={(props.children as unknown[]).some(isSection) ? "flex flex-col gap-12" : "flex flex-col gap-4"}>{renderNode(props.children)}</div>),
    piece("Section", ({ props, renderNode }) => (
      <Section title={props.title}>
        <div className="flex flex-col gap-4">{renderNode(props.children)}</div>
      </Section>
    )),
    // The children are the parser's plain nodes, not React elements, so the array itself is counted.
    piece("Row", ({ props, renderNode }) => <SideBySide columns={(props.children as unknown[]).length > 2 ? 3 : 2}>{renderNode(props.children)}</SideBySide>),
    piece("Figure", ({ props }) => <FigurePiece title={props.title} measure={props.measure} rows={(props.rows ?? []) as Row[]} />),
    chart("Bars", BarsChart),
    chart("Ring", RingChart),
    chart("Trend", TrendPiece),
    chart("HeatGrid", HeatPiece),
    chart("Dots", DotsPiece),
    chart("Spread", SpreadPiece),
    chart("Table", TablePiece),
    chart("OrderList", OrderListPiece),
    piece("Note", ({ props }) => <p className="max-w-prose text-pretty text-base text-secondary">{props.text}</p>),
    piece("Choice", ({ props }) => <ChoicePiece value={props.value} options={props.options} />),
  ],
});
