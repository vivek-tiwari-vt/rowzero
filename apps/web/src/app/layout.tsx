import "@fontsource-variable/ibm-plex-sans/wght.css";
import "@fontsource-variable/jetbrains-mono/wght.css";
import "./globals.css";
import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import { MotionRoot } from "@/components/shell/MotionRoot";
import { THEME_INIT_SCRIPT } from "@/lib/theme";
import { AccountProvider } from "@/state/account";
import { ThemeProvider } from "@/state/theme";

export const metadata: Metadata = {
  // Where the site is reached: the picture for shared links needs a full address. Read when building.
  metadataBase: new URL(process.env.SITE_URL || "http://localhost:3000"),
  title: { default: "RowZero", template: "%s, RowZero" },
  description: "It spots orders about to go wrong, prices each fix, and starts the best one.",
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
              <AccountProvider>{children}</AccountProvider>
            </ThemeProvider>
          </Suspense>
        </MotionRoot>
      </body>
    </html>
  );
}
