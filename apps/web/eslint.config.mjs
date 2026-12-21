import { FlatCompat } from "@eslint/eslintrc";

const compat = new FlatCompat({ baseDirectory: import.meta.dirname });

const call = (name, message) => [
  { selector: `CallExpression[callee.name='${name}']`, message },
  {
    selector: `CallExpression[callee.object.name=/^(window|globalThis)$/][callee.property.name='${name}']`,
    message,
  },
];

const FETCH = call("fetch", "Do not call fetch here. Add a typed function to src/lib/api/client.ts and call it from a hook in src/hooks.");
const TIMERS = ["setTimeout", "setInterval"].flatMap((name) =>
  call(name, `No ${name} here. Timers live only in src/hooks/useWorkspaceStream.ts; use a CSS animation with onAnimationEnd, or extend that hook.`),
);
const COLOUR = "#[0-9a-fA-F]{3,8}\\b|\\b(oklch|rgba?|hsla?)\\(";
const COLOUR_MESSAGE =
  "No colour literals in code (#hex, oklch(, rgb(, hsl(). Use a Tailwind token class, or var(--token) for charts. Colour values live only in globals.css and tailwind.config.ts.";
const HEX = [
  { selector: `Literal[value=/${COLOUR}/]`, message: COLOUR_MESSAGE },
  { selector: `TemplateElement[value.cooked=/${COLOUR}/]`, message: COLOUR_MESSAGE },
];

// Class-name bans (docs/03 2.7) over string and template literals. `B` is the boundary before a class name.
const B = "(^|[\\s:!])";
const E = "($|\\s)";
const PALETTE =
  "slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black";
const classBan = (pattern, message) => [
  { selector: `Literal[value=/${pattern}/]`, message },
  { selector: `TemplateElement[value.cooked=/${pattern}/]`, message },
];
const CLASSES = [
  classBan(
    `${B}(bg|text|border|ring|fill|stroke|outline|divide|from|via|to)-(${PALETTE})(-[0-9]+)?($|[^a-z-])`,
    "Tailwind palette colours do not exist here. Use a token class: text-primary/secondary/muted, bg-canvas/panel/elevated/subtle, text-warn, bg-warn-bg, border-strong, and so on (see docs/03 2.1).",
  ),
  classBan(`${B}bg-gradient-`, "No gradients (docs/03 2.7). Use a flat token colour."),
  classBan(`${B}(backdrop-blur|blur)(-|${E})`, "No blur or glass (docs/03 2.7). Dim with a flat scrim, separate with a hairline."),
  classBan(`${B}shadow-(sm|md|lg|xl|2xl|inner)${E}`, "No default shadows. In-flow elements have none; floating layers use shadow-float."),
  classBan(`${B}rounded(-[trbl]{1,2})?-(xl|2xl|3xl)${E}`, "No radius above lg. Use rounded-sm, rounded-md, rounded-lg or rounded-full."),
  classBan(`${B}animate-`, "No animate-* utilities. Motion is only the five interactions of docs/03 2.6, built from the classes in globals.css."),
  classBan(`${B}uppercase${E}`, "No uppercase labels (docs/03 2.7). Write the label in sentence case."),
  classBan(`${B}tracking-[a-z]+${E}`, "No letter-spacing on labels (docs/03 2.2). Remove it."),
  classBan(`${B}italic${E}`, "No italics (docs/03 2.2). Use weight (font-medium) to emphasise."),
  classBan(`${B}text-(xs|sm|lg|xl|[2-9]xl)${E}`, "Use the type scale: text-micro, text-dense, text-base, text-title, text-figure, text-hero."),
  classBan(
    `${B}(bg|text|border|rounded|shadow|ring|fill|stroke)-\\[`,
    "No arbitrary values for colour, radius or font size. Add a token to globals.css and tailwind.config.ts, or use the scale.",
  ),
].flat();
const EFFECTS = ["useEffect", "useLayoutEffect"].flatMap((name) => {
  const message = `No ${name} in components or pages. Move it into a hook in src/hooks (data loading and DOM effects alike) and call that hook.`;
  return [
    { selector: `CallExpression[callee.name='${name}']`, message },
    { selector: `CallExpression[callee.object.name='React'][callee.property.name='${name}']`, message },
  ];
});

const syntax = (...groups) => ["error", ...groups.flat()];

const ban = (group, message) => ({ group, message });
const area = (name) => [`@/${name}`, `@/${name}/**`, `**/${name}`, `**/${name}/**`];
const sibling = (name) => [`@/components/${name}`, `@/components/${name}/**`, `../${name}`, `../${name}/**`];
const CLIENT = ban(
  ["@/lib/api/client", "@/lib/api/client.ts", "**/api/client", "**/api/client.ts", "./client", "./client.ts"],
  "Do not import the API client here. Only src/hooks and src/state may; add or use a hook (useAction, useWorkspaceStream, ...).",
);
const imports = (...patterns) => ["error", { patterns }];
const LIB_UP = ban(
  [...area("hooks"), ...area("state"), ...area("components"), ...area("app")],
  "src/lib is the bottom layer and imports nothing from hooks, state, components or app. Move the shared piece down into src/lib.",
);
const DOWN = ban(
  [...area("components"), ...area("app")],
  "src/hooks and src/state must not import components or app. Pass data in through arguments or return it.",
);
const UI_UP = ban(
  ["shell", "command", "arena", "connect", "finops"].flatMap(sibling),
  "src/components/ui is the primitive layer and imports no screen or shell folder. Pass things in as props or children.",
);
const screenPeers = (self) =>
  ban(
    ["command", "arena", "connect", "finops"].filter((name) => name !== self).flatMap(sibling),
    "Screen folders must not import each other. Move the shared piece into src/components/ui (or src/lib) and import it from there.",
  );

const base = [FETCH, TIMERS, HEX];
const SCREENS = ["command", "arena", "connect", "finops"];

const config = [
  { ignores: [".next/**", "node_modules/**", "src/lib/api/schema.d.ts"] },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  { linterOptions: { noInlineConfig: true } },
  { files: ["src/**/*.{ts,tsx}"], rules: { "no-restricted-syntax": syntax(...base) } },
  { files: ["src/lib/api/client.ts"], rules: { "no-restricted-syntax": syntax(TIMERS, HEX) } },
  { files: ["src/hooks/useWorkspaceStream.ts"], rules: { "no-restricted-syntax": syntax(FETCH, HEX) } },
  {
    files: ["src/components/**/*.{ts,tsx}", "src/app/**/*.{ts,tsx}"],
    rules: { "no-restricted-syntax": syntax(...base, EFFECTS, CLASSES) },
  },
  { files: ["src/lib/**/*.ts"], rules: { "no-restricted-imports": imports(LIB_UP, CLIENT) } },
  { files: ["src/hooks/**/*.{ts,tsx}", "src/state/**/*.{ts,tsx}"], rules: { "no-restricted-imports": imports(DOWN) } },
  { files: ["src/app/**/*.{ts,tsx}", "src/components/shell/**/*.{ts,tsx}"], rules: { "no-restricted-imports": imports(CLIENT) } },
  { files: ["src/components/ui/**/*.{ts,tsx}"], rules: { "no-restricted-imports": imports(UI_UP, CLIENT) } },
  ...SCREENS.map((name) => ({
    files: [`src/components/${name}/**/*.{ts,tsx}`],
    rules: { "no-restricted-imports": imports(screenPeers(name), CLIENT) },
  })),
];

export default config;
