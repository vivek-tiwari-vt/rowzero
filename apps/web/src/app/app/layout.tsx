import type { ReactNode } from "react";
import { AppFrame } from "@/components/shell/AppFrame";
import { AppProviders } from "@/components/shell/AppProviders";

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <AppProviders>
      <AppFrame>{children}</AppFrame>
    </AppProviders>
  );
}
