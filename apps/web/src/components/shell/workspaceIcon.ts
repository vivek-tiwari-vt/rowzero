import { CreditCard, Cpu, Factory, Stethoscope, Table2, Truck, UserMinus, type LucideIcon } from "lucide-react";

const BY_TEMPLATE = new Map<string, LucideIcon>([
  ["fintech_checkout", CreditCard],
  ["clinical_readmission", Stethoscope],
  ["cnc_yield_guard", Factory],
  ["nebius_gpu_finops", Cpu],
  ["saas_churn_guard", UserMinus],
  ["supply_chain_tariff", Truck],
]);

/** One icon per seeded template; a custom workspace has no template and gets the table. */
export const workspaceIcon = (template: string | null): LucideIcon => (template && BY_TEMPLATE.get(template)) || Table2;
