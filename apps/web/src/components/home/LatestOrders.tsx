import Link from "next/link";
import { EmptyState } from "@/components/ui/EmptyState";
import { Section } from "@/components/ui/Section";
import type { OrderContext } from "@/hooks/useOrderContext";
import type { Decision } from "@/lib/api/types";
import { withBusiness } from "@/lib/pages";
import { OrderGrid } from "./OrderGrid";
import { OrderNote } from "./OrderNote";

interface Props {
  context: OrderContext;
  slug: string;
  decisions: readonly Decision[];
  complete: boolean;
  onOpen: (decisionId: string) => void;
}

/** The newest six, as every screen shows an order. */
export function LatestOrders({ context, slug, decisions, complete, onOpen }: Props) {
  const { noun } = context.words;
  return (
    <Section
      title={`Latest ${noun.many}`}
      actions={
        <Link href={withBusiness("/app/orders", slug)} className="lone-link">
          All {noun.many}
        </Link>
      }
    >
      {decisions.length ? (
        <OrderGrid context={context} orders={decisions.slice(0, 6)} columns={2} onOpen={onOpen} />
      ) : complete ? (
        <OrderNote>
          <EmptyState message={`The newest ${noun.many} are listed here as they come in.`} />
        </OrderNote>
      ) : (
        <OrderGrid orders={null} count={6} columns={2} />
      )}
    </Section>
  );
}
