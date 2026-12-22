"use client";

import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { IconSwap } from "@/components/ui/IconSwap";
import { useTheme } from "@/state/theme";

/** `named` writes what it does beside the icon, for a list where an icon alone says nothing. */
export function ThemeToggle({ named = false }: { named?: boolean }) {
  const { theme, toggle } = useTheme();
  const label = theme === "dark" ? "Switch to light theme" : "Switch to dark theme";
  return (
    <Button
      variant="ghost"
      className="max-md:min-h-touch max-md:min-w-touch"
      aria-label={label}
      onClick={(event) => {
        const box = event.currentTarget.getBoundingClientRect();
        toggle({ x: box.left + box.width / 2, y: box.top + box.height / 2 });
      }}
    >
      <IconSwap from={Moon} to={Sun} swapped={theme === "dark"} />
      {named ? label : null}
    </Button>
  );
}
