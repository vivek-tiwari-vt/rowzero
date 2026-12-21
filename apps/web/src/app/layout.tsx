import "@fontsource-variable/ibm-plex-sans/wght.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "./globals.css";
import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import { Shell } from "@/components/shell/Shell";
import { THEME_INIT_SCRIPT } from "@/lib/theme";
import { StreamProvider } from "@/state/stream";
import { ThemeProvider } from "@/state/theme";
import { ToastProvider } from "@/state/toast";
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
        {/* useSearchParams (the ?ws= slug) needs a Suspense boundary for static builds. */}
        <Suspense fallback={null}>
          <ThemeProvider>
            <ToastProvider>
              <WorkspaceProvider>
                <StreamProvider>
                  <Shell>{children}</Shell>
                </StreamProvider>
              </WorkspaceProvider>
            </ToastProvider>
          </ThemeProvider>
        </Suspense>
      </body>
    </html>
  );
}
