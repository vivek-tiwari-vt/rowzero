import type { Config } from "tailwindcss";

const token = (name: string) => `var(--${name})`;

// The theme is REPLACED, not extended: only token colours, the six type sizes, four radii and the
// spacing steps of docs/03 exist. A class outside this vocabulary is not generated.
const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    colors: {
      transparent: "transparent",
      current: "currentColor",
      canvas: token("bg-canvas"),
      panel: token("bg-panel"),
      elevated: token("bg-elevated"),
      subtle: token("bg-subtle"),
      paper: token("bg-paper"),
      primary: token("text-primary"),
      secondary: token("text-secondary"),
      muted: token("text-muted"),
      accent: token("accent"),
      "accent-contrast": token("accent-contrast"),
      critical: token("status-critical"),
      "critical-bg": token("status-critical-bg"),
      warn: token("status-warn"),
      "warn-bg": token("status-warn-bg"),
      safe: token("status-safe"),
      "safe-bg": token("status-safe-bg"),
      nvidia: token("accent-nvidia"),
      nebius: token("accent-nebius"),
    },
    // Hairlines: `border` is the subtle one; `border-strong` for emphasis; hue borders for states.
    borderColor: {
      DEFAULT: token("border-subtle"),
      subtle: token("border-subtle"),
      strong: token("border-strong"),
      muted: token("text-muted"),
      transparent: "transparent",
      current: "currentColor",
      accent: token("accent"),
      critical: token("status-critical"),
      warn: token("status-warn"),
      safe: token("status-safe"),
    },
    fontSize: {
      micro: ["11px", "16px"],
      dense: ["12px", "16px"],
      base: ["13px", "20px"],
      title: ["15px", "22px"],
      figure: ["20px", "28px"],
      hero: ["28px", "32px"],
    },
    fontWeight: { normal: "400", medium: "500", semibold: "600" },
    fontFamily: {
      sans: ['"IBM Plex Sans Variable"', "ui-sans-serif", "system-ui", "sans-serif"],
      mono: ['"IBM Plex Mono"', "ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
    },
    borderRadius: { none: "0", sm: "4px", md: "6px", lg: "10px", full: "9999px" },
    boxShadow: { none: "none", float: token("shadow-float") },
    spacing: {
      0: "0px",
      px: "1px",
      0.5: "2px",
      1: "4px",
      2: "8px",
      3: "12px",
      4: "16px",
      6: "24px",
      8: "32px",
    },
    transitionDuration: {
      DEFAULT: token("dur-fast"),
      fast: token("dur-fast"),
      base: token("dur-base"),
      slow: token("dur-slow"),
    },
    transitionTimingFunction: { DEFAULT: token("ease-out"), out: token("ease-out") },
    animation: {},
    keyframes: {},
    extend: {
      // Fixed sizes of the shell and controls (docs/03 2.3).
      height: {
        pill: "20px",
        control: "28px",
        row: "32px",
        toolbar: "44px",
        bar: "48px",
        dvh: "100dvh",
        track: "4px",
      },
      minHeight: { control: "28px", row: "32px", dvh: "100dvh" },
      width: { rail: "288px", inspector: "400px", menu: "280px", switcher: "400px", badge: "192px" },
      minWidth: { control: "28px" },
      maxWidth: { prose: "72ch", menu: "280px", modal: "480px" },
      size: { dot: "6px" },
      scale: { press: "0.97" },
      borderWidth: { 3: "3px" },
    },
  },
  plugins: [],
};

export default config;
