"use client";

import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useTheme } from "@/state/theme";

export function ThemeToggle() {
  const { theme, toggle } = useTheme();
  return <Button variant="ghost" icon={theme === "dark" ? Sun : Moon} aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"} onClick={toggle} />;
}
