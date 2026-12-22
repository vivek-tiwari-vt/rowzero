import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

const call = (name, message) => [
  { selector: `CallExpression[callee.name='${name}']`, message },
  {
    selector: `CallExpression[callee.object.name=/^(window|globalThis)$/][callee.property.name='${name}']`,
    message,
  },
];

const FETCH = call("fetch", "Do not call fetch here. Add a typed function to src/lib/api/client.ts and call it from a hook in src/hooks.");
const TIMERS = ["setTimeout", "setInterval", "requestAnimationFrame"].flatMap((name) =>
  call(
    name,
    `No ${name} here. Timers live only in src/hooks/useWorkspaceStream.ts; use a CSS animation with onAnimationEnd, the declarative API of motion (animate, layout, layoutId), or extend that hook.`,
  ),
);
const COLOUR = "#[0-9a-fA-F]{3,8}\\b|\\b(oklch|rgba?|hsla?)\\(";
const COLOUR_MESSAGE =
  "No colour literals in code (#hex, oklch(, rgb(, hsl(). Use a Tailwind token class, or var(--token) for charts. Colour values live only in globals.css and tailwind.config.ts.";
const HEX = [
  { selector: `Literal[value=/${COLOUR}/]`, message: COLOUR_MESSAGE },
  { selector: `TemplateElement[value.cooked=/${COLOUR}/]`, message: COLOUR_MESSAGE },
];

// A sentence quotes a name with “ ”. A file whose quotes are code restates its rules without this one.
const QUOTES = [{ selector: 'TemplateElement[tail=false][value.raw=/"$/]', message: "Quote a name a person reads with “ ”, not straight quotes." }];

// Class-name bans (docs/03 10) over string and template literals. `B` is the boundary before a class name.
const B = "(^|[\\s:!])";
const E = "($|\\s)";
const PALETTE =
  "slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black";
const classBan = (pattern, message) => [
  { selector: `Literal[value=/${pattern}/]`, message },
  { selector: `TemplateElement[value.cooked=/${pattern}/]`, message },
];
// Gradients are data only (docs/03 10): an area fill and a ramp legend. The chart kit draws both, so only it may use a gradient class.
const GRADIENT = classBan(
  `${B}bg-gradient-`,
  "No gradient classes outside src/components/charts (docs/03 2, 10). Use a flat token colour, or build the area fill or ramp legend in the chart kit.",
);
const CLASSES = [
  classBan(
    `${B}(bg|text|border|ring|fill|stroke|outline|divide|from|via|to)-(${PALETTE})(-[0-9]+)?($|[^a-z-])`,
    "Tailwind palette colours do not exist here. Use a token class: text-primary/secondary/muted, bg-canvas/panel/elevated/subtle, text-warn, bg-warn-bg, text-accent-text, series-1..6, heat-0..7, cool-0..7, div-neg-3..div-pos-3, border-strong, and so on (see docs/03 2).",
  ),
  classBan(`${B}(backdrop-blur|blur)(-|${E})`, "No blur or glass (docs/03 10). Dim with a flat scrim, separate with a hairline."),
  classBan(`${B}shadow-(sm|md|lg|xl|2xl|inner)${E}`, "No default shadows. In-flow elements have none, a tile uses shadow-tile, and floating layers (menu, popover, toast, modal) use shadow-float."),
  classBan(`${B}rounded(-[trbl]{1,2})?-(xl|2xl|3xl)${E}`, "No radius above lg. Use rounded-sm, rounded-md, rounded-lg or rounded-full."),
  classBan(`${B}animate-`, "No animate-* utilities. Motion is only what docs/03 section 6 lists: use a class of globals.css (data-fresh, live-dot, ood-ring, toast-life, press), the motion components, or a CSS animation with onAnimationEnd."),
  classBan(`${B}uppercase${E}`, "No uppercase labels (docs/03 10). Write the label in sentence case."),
  classBan(`${B}tracking-[a-z]+${E}`, "No letter-spacing on labels (docs/03 2). Remove it."),
  classBan(`${B}italic${E}`, "No italics (docs/03 2). Use weight (font-medium) to emphasise."),
  classBan(`${B}text-(xs|sm|lg|xl|[2-9]xl)${E}`, "Use the type scale: text-micro, text-dense, text-base, text-title, text-lede, text-figure, text-hero, text-display."),
  classBan(
    `${B}(bg|text|border|rounded|shadow|ring|fill|stroke)-\\[`,
    "No arbitrary values for colour, radius or font size. Add a token to globals.css and tailwind.config.ts, or use the scale.",
  ),
].flat();
// Amber means "do this next" (docs/03 2): only the one primary button and the count of what waits wear it.
const ACTION = classBan(
  `${B}(bg|text|border|ring|fill|stroke|outline|decoration|divide|from|via|to)-action|var\\(--action`,
  'No action (amber) colour here. Use <Button variant="primary"> for the one next step, ui/CountBadge for what waits, and the navy accent tokens for anything selected, linked or active.',
);
// The finish (docs/03 11): spacing, weight and floating widths are set once, in components/ui.
const TITLE = classBan(
  `${B}(text-title${E}.*font-medium|font-medium${E}.*text-title${E})`,
  "A title is semibold (550), not medium. Use font-semibold, or ui/Section, which sets its heading for you.",
);
// shadow-tile, or the box without it: rounded-lg together with a card's ground or padding.
const CARD = classBan(
  `${B}shadow-tile${E}|^(?=.*(^|\\s)rounded-lg(\\s|$))(?=.*(^|\\s)(bg-panel|p-card)(\\s|$))`,
  "No card built by hand. Use ui/Card (side by side in ui/CardRow) or charts/ChartCard.",
);
const HEADINGS = {
  selector: "JSXOpeningElement[name.name=/^h[12]$/]",
  message: "No page or section heading set by hand. Use ui/PageHeader or ui/Section, inside ui/PageColumn.",
};
const POPOVER = {
  selector: "JSXOpeningElement[name.name='Popover'] > JSXAttribute[name.name='className'] Literal[value=/(^|[\\s:])(m(ax|in)-)?w-full($|\\s)/]",
  message: "A popover's width must not come from the button that opens it (w-full, min-w-full and max-w-full are that button's). Give it a width such as w-menu or w-notify, or none.",
};
// The screens built on PageHeader, Section and Card; the old ones go away.
const PAGES_OF_UI = ["home", "inbox", "orders", "results", "ask", "automations", "models", "own-ai", "apps", "add", "proof", "record", "team", "account"];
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
const SCREENS = ["site", "watch", "home", "inbox", "orders", "own-ai", "results", "ask", "automations", "models", "apps", "add", "proof", "record", "team", "account", "auth", "command", "arena", "connect", "finops"];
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
  ["shell", ...SCREENS].flatMap(sibling),
  "src/components/ui is the primitive layer and imports no screen or shell folder. Pass things in as props or children.",
);
const CHARTS_UP = ban(
  ["shell", ...SCREENS].flatMap(sibling),
  "src/components/charts is the chart kit, on the same level as src/components/ui: it imports lib, hooks, state and ui, never the shell or a screen folder. Pass data and handlers in as props.",
);
const screenPeers = (self) =>
  ban(
    SCREENS.filter((name) => name !== self).flatMap(sibling),
    "Screen folders must not import each other. Move the shared piece into src/components/ui (or src/lib) and import it from there.",
  );

const OPENUI = ban(["@openuidev/*"], "Only src/components/ask/openui may import OpenUI. Render a screen through its GeneratedScreen component.");
const base = [FETCH, TIMERS, HEX, QUOTES];

const config = [
  { ignores: [".next/**", ".next-e2e/**", "node_modules/**", "src/lib/api/schema.d.ts"] },
  ...nextVitals,
  ...nextTypescript,
  // These five judge code for the React Compiler, which this project does not use.
  { rules: Object.fromEntries(["refs", "set-state-in-effect", "immutability", "incompatible-library", "purity"].map((name) => [`react-hooks/${name}`, "off"])) },
  { linterOptions: { noInlineConfig: true } },
  { files: ["src/**/*.{ts,tsx}"], rules: { "no-restricted-syntax": syntax(...base) } },
  { files: ["src/lib/api/client.ts"], rules: { "no-restricted-syntax": syntax(TIMERS, HEX, QUOTES) } },
  { files: ["src/hooks/useWorkspaceStream.ts"], rules: { "no-restricted-syntax": syntax(FETCH, HEX, QUOTES) } },
  { files: ["src/lib/screens/programs.ts", "src/**/*.test.ts"], rules: { "no-restricted-syntax": syntax(FETCH, TIMERS, HEX) } },
  {
    files: ["src/components/**/*.{ts,tsx}", "src/app/**/*.{ts,tsx}"],
    rules: { "no-restricted-syntax": syntax(...base, EFFECTS, CLASSES, GRADIENT, ACTION, TITLE, POPOVER) },
  },
  {
    files: PAGES_OF_UI.map((name) => `src/components/${name}/**/*.{ts,tsx}`),
    rules: { "no-restricted-syntax": syntax(...base, EFFECTS, CLASSES, GRADIENT, ACTION, TITLE, POPOVER, CARD, HEADINGS) },
  },
  {
    files: ["src/components/shell/**/*.{ts,tsx}", "src/components/auth/**/*.{ts,tsx}"],
    rules: { "no-restricted-syntax": syntax(...base, EFFECTS, CLASSES, GRADIENT, ACTION, TITLE, POPOVER, CARD) },
  },
  {
    files: ["src/components/charts/**/*.{ts,tsx}"],
    rules: { "no-restricted-syntax": syntax(...base, EFFECTS, CLASSES, ACTION, TITLE, POPOVER) },
  },
  {
    files: ["src/components/ui/Button.tsx", "src/components/ui/CountBadge.tsx"],
    rules: { "no-restricted-syntax": syntax(...base, EFFECTS, CLASSES, GRADIENT, TITLE) },
  },
  { files: ["src/lib/**/*.ts"], rules: { "no-restricted-imports": imports(LIB_UP, CLIENT, OPENUI) } },
  { files: ["src/hooks/**/*.{ts,tsx}", "src/state/**/*.{ts,tsx}"], rules: { "no-restricted-imports": imports(DOWN, OPENUI) } },
  { files: ["src/app/**/*.{ts,tsx}", "src/components/shell/**/*.{ts,tsx}"], rules: { "no-restricted-imports": imports(CLIENT, OPENUI) } },
  { files: ["src/components/ui/**/*.{ts,tsx}"], rules: { "no-restricted-imports": imports(UI_UP, CLIENT, OPENUI) } },
  { files: ["src/components/charts/**/*.{ts,tsx}"], rules: { "no-restricted-imports": imports(CHARTS_UP, CLIENT, OPENUI) } },
  ...SCREENS.map((name) => ({
    files: [`src/components/${name}/**/*.{ts,tsx}`],
    rules: { "no-restricted-imports": imports(screenPeers(name), CLIENT, OPENUI) },
  })),
  {
    files: ["src/components/ask/openui/**/*.{ts,tsx}"],
    rules: { "no-restricted-imports": imports(screenPeers("ask"), CLIENT) },
  },
];

export default config;
