"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { CardRow } from "@/components/ui/CardRow";
import { Section } from "@/components/ui/Section";
import { PREPARED } from "@/lib/screens/programs";
import { GeneratedScreen, type ToolProvider } from "./openui/GeneratedScreen";

/** The six ready-made screens, each shown by its own chart with today's figures. */
export function PreparedScreens({ tools, hrefOf }: { tools: ToolProvider; hrefOf: (key: string) => string }) {
  const [asked, setAsked] = useState(0);
  const [failed, setFailed] = useState<Record<string, boolean>>({});
  const heading = useRef<HTMLHeadingElement>(null);
  return (
    <Section
      title="Ready-made screens"
      headingRef={heading}
      line="Open one to see all of it."
      actions={
        Object.values(failed).some(Boolean) ? (
          <Button
            variant="quiet"
            onClick={() => {
              heading.current?.focus({ preventScroll: true }); // this button goes once they load
              setAsked(asked + 1);
            }}
          >
            Try again
          </Button>
        ) : null
      }
    >
      <CardRow columns="2-3">
        {PREPARED.map((screen) => (
          <Card key={screen.key} className="relative hover:border-strong">
            <div>
              <Link href={hrefOf(screen.key)} className="text-base font-semibold text-primary after:absolute after:inset-0 after:rounded-lg">
                {screen.name}
              </Link>
              <p className="text-pretty text-dense text-secondary">{screen.question}</p>
            </div>
            {/* A picture of the screen: nothing in it can be pointed at or reached by key. */}
            <div inert className="flex flex-1 flex-col">
              <GeneratedScreen program={screen.preview} tools={tools} isPreview asked={asked} onFailed={(is) => setFailed((old) => (Boolean(old[screen.key]) === is ? old : { ...old, [screen.key]: is }))} />
            </div>
          </Card>
        ))}
      </CardRow>
    </Section>
  );
}
