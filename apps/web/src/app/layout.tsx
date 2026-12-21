import "@fontsource-variable/ibm-plex-sans/wght.css";
import "@fontsource-variable/jetbrains-mono/wght.css";
import "./globals.css";
import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import { MotionRoot } from "@/components/shell/MotionRoot";
import { Shell } from "@/components/shell/Shell";
import { THEME_INIT_SCRIPT } from "@/lib/theme";
import { GuideProvider } from "@/state/guide";
import { HealthProvider } from "@/state/health";
import { NotificationsProvider } from "@/state/notifications";
import { StreamProvider } from "@/state/stream";
import { ThemeProvider } from "@/state/theme";
import { WorkspaceProvider } from "@/state/workspace";

export const metadata: Metadata = {
  title: "RowZero",
  description: "A live risk desk for tabular data.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body>
        <MotionRoot>
          {/* useSearchParams (the ?ws= slug) needs a Suspense boundary for static builds. */}
          <Suspense fallback={null}>
            <ThemeProvider>
              <NotificationsProvider>
                <HealthProvider>
                  <WorkspaceProvider>
                    <StreamProvider>
                      <GuideProvider>
                        <Shell>{children}</Shell>
                      </GuideProvider>
                    </StreamProvider>
                  </WorkspaceProvider>
                </HealthProvider>
              </NotificationsProvider>
            </ThemeProvider>
          </Suspense>
        </MotionRoot>
      </body>
    </html>
  );
}
