import type { Metadata } from "next";
import { OrdersScreen } from "@/components/orders/OrdersScreen";
import { pageAt } from "@/lib/pages";

export const metadata: Metadata = { title: pageAt("/app/orders").name };

export default function Page() {
  return <OrdersScreen />;
}
