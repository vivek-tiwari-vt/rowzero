# Design System & Frontend Specification: RowZero 3.0

Design system name: **Obsidian Dark Precision Command**, second edition (2026-12-21). This file is the single source for how the UI looks, reads and moves. Where it and a brief disagree, this file wins. Every rule below is written so it can be checked against a screenshot or the code.

The first edition (graphite, status hues only, no charts on `/`, no motion) was rejected by the owner as generic, bare and cluttered. This edition goes back to the owner's original brief (blue-black surfaces, indigo, Nebius cyan, NVIDIA green, live charts, JetBrains Mono figures) and adds a data palette, a chart and heatmap kit, a notification centre and motion.

## 1. Design Position and First Principles

**Who and what for.** A judge with three minutes, on a laptop, lands in a live risk desk for tabular data. Each screen answers one question: which row needs a decision, what the rescue is worth in dollars, and why the number can be trusted.

**The one idea: the data is the decoration.** Every colourful thing on screen is a real measurement: a heatmap of where the money at risk sits, a ribbon of class probabilities, every lever option priced in a grid. Nothing is coloured or animated to fill space.

Kept from the original system: no login and no hero banner (`/` opens on `fintech_checkout`, dark, streaming at 900 ms, with one dismissible ribbon line), tabular figures on every number, the 4-zone shell, clickable verified-SQL pills, engine provenance badges. **No number, mark or status is shown that did not come from an API response**; a figure the client derives from API rows says what it was computed over ("last 48 rows").

### 1.1 Principles

1. **One question per screen, one filled button per view.** `/`: which row needs me and what is it worth. `/arena`: does it beat the baselines on few labels. `/connect`: what do I do next. `/finops`: what does it cost and does it survive preemption.
2. **Show, then tell.** Where a chart can replace a list or a sentence, it does: 32 anchor switches become a class-balance bar, three lever dropdowns become a priced grid, four totals become tiles with a trend.
3. **Remove before adding.** Each panel shows its summary first; detail sits behind one disclosure (anchor list, row payload, alternative actions). Never more than one expanded action card.
4. **Colour has four jobs and each has its own tokens** (2.1): interaction (indigo), provenance (NVIDIA green, Nebius cyan), status (safe, warn, critical), data (series hues and three ramps). A token is never borrowed for another job.
5. **Never colour alone.** Every status has a word and an icon; every series has a legend entry or a direct label; every heat cell has a tooltip with its figures.
6. **Hierarchy from weight, lightness, size on the scale, and position.** Three text levels. If two things look equally important, one of them is wrong.
7. **Group with space; a tile is for a chart or a repeated object.** No tile inside a tile. Zones are separated by one hairline.
8. **Animate less what is used more.** The grid animates least (a fresh-row wash only). Motion answers an action or marks a change in live data, and is under 300 ms.
9. **Fitts, Hick, Miller.** Targets at least 28 px tall with a 32 px hit area; at most 5 controls in a toolbar, 4 tiles in a row, 2 inspector tabs.
10. **Doherty.** A click shows its pressed state at once; a pending state appears only after 150 ms. Measured latency is shown as data, never faked.
11. **Postel and Jakob.** Inputs accept `$1,200`, `1200` and ` 12.5 `; tables behave like tables (`J`/`K`, arrows, `Enter`, `Esc`, visible focus).
12. **Charts follow the data-viz rules in 2.8**: one axis, thin marks, recessive grid, legends, hover on every mark, a palette that passed the validator.

Sources, from the owner's second brain (hub "Frontend, UI/UX principles and design"): "CSS polish rules for AI-built UIs" and "UX laws and animation principles" (verified); "UI micro-interactions to ask AI for" (plausible; the motion list in 2.6); "UI component libraries and design reference sites" (unverified; libraries checked individually, see 2.9); "Claude design skills and plugins" (plausible; the Unslop pass list is the review checklist in section 6).

---

## 2. Tokens and Craft Rules (`apps/web/src/app/globals.css`)

`globals.css` and `tailwind.config.ts` are the only files that may contain a colour literal. Colours are built in OKLCH. Tailwind classes map to these variables one to one; opacity modifiers (`bg-x/50`) are not used on token colours, a tint is its own token. Recharts and SVG read colours as `var(--token)`.

### 2.1 Colour

```css
:root {
  /* Surfaces: the owner's blue-black, lighter is nearer */
  --bg-canvas: oklch(0.150 0.011 267);
  --bg-panel: oklch(0.192 0.019 265);
  --bg-elevated: oklch(0.227 0.025 266);  /* menus, modals, selected row, tiles on panel */
  --bg-subtle: oklch(0.266 0.034 266);    /* hover, inputs, tracks, empty heat cell */
  --bg-paper: oklch(0.985 0 0);

  --border-subtle: oklch(1 0 0 / 0.07);
  --border-strong: oklch(1 0 0 / 0.14);

  --text-primary: oklch(0.970 0.006 264);
  --text-secondary: oklch(0.74 0.030 261);
  --text-muted: oklch(0.66 0.035 262);

  /* Interaction: indigo */
  --accent: oklch(0.56 0.21 277);              /* filled button, switch on, selection bar */
  --accent-contrast: oklch(1 0 0);             /* text on --accent */
  --accent-text: oklch(0.76 0.13 277);         /* active tab, links, focus ring, chart brand line */
  --accent-soft: oklch(0.56 0.21 277 / 0.16);  /* selected row, active nav pill, fresh-row wash */

  /* Status: reserved, always with a word and an icon */
  --status-critical: oklch(0.70 0.19 15);
  --status-critical-bg: oklch(0.70 0.19 15 / 0.14);
  --status-warn: oklch(0.83 0.15 80);
  --status-warn-bg: oklch(0.83 0.15 80 / 0.14);
  --status-safe: oklch(0.77 0.15 160);
  --status-safe-bg: oklch(0.77 0.15 160 / 0.13);

  /* Provenance */
  --accent-nvidia: #76B900;
  --accent-nebius: oklch(0.754 0.139 232);

  /* Data, categorical: fixed order, never cycled. Validated (2.8). */
  --series-1: #808aff;  /* indigo */
  --series-2: #b79909;  /* yellow */
  --series-3: #e652a3;  /* magenta */
  --series-4: #e57c20;  /* orange */
  --series-5: #0fadc9;  /* cyan */
  --series-6: #7cae20;  /* lime */
  --series-none: var(--text-muted);  /* safe classes, "Other" */
  --lane-rowzero: var(--series-1);
  --lane-xgboost: var(--series-4);
  --lane-llm: var(--series-5);

  /* Data, sequential "ember": risk and money at risk. Lightness rises with the value. */
  --heat-0: var(--bg-subtle);
  --heat-1: oklch(0.30 0.09 290);
  --heat-2: oklch(0.38 0.14 305);
  --heat-3: oklch(0.47 0.18 330);
  --heat-4: oklch(0.57 0.20 355);
  --heat-5: oklch(0.68 0.19 30);
  --heat-6: oklch(0.79 0.16 65);
  --heat-7: oklch(0.90 0.14 98);

  /* Data, sequential "glacier": neutral magnitude (probability, counts, time) */
  --cool-0: var(--bg-subtle);
  --cool-1: oklch(0.30 0.06 262);
  --cool-2: oklch(0.38 0.09 258);
  --cool-3: oklch(0.47 0.12 252);
  --cool-4: oklch(0.57 0.13 242);
  --cool-5: oklch(0.67 0.12 228);
  --cool-6: oklch(0.78 0.10 208);
  --cool-7: oklch(0.89 0.08 190);

  /* Data, diverging: loss to gain through a neutral midpoint (Net ΔEV) */
  --div-neg-3: oklch(0.66 0.20 16);
  --div-neg-2: oklch(0.50 0.14 16);
  --div-neg-1: oklch(0.36 0.08 16);
  --div-0: var(--bg-subtle);
  --div-pos-1: oklch(0.36 0.06 180);
  --div-pos-2: oklch(0.52 0.10 178);
  --div-pos-3: oklch(0.72 0.13 175);

  --ramp-ink-low: var(--text-primary);   /* text on ramp steps 0 to 4 and on div steps 0, ±1, ±2 */
  --ramp-ink-high: oklch(0.15 0.011 267); /* text on ramp steps 5 to 7 and on div steps ±3 */

  --scrim: oklch(0.12 0.015 267 / 0.66);
  --shadow-float: 0 0 0 1px var(--border-strong), 0 12px 32px oklch(0 0 0 / 0.5);
  --shadow-tile: inset 0 1px 0 oklch(1 0 0 / 0.04);

  --ease-out: cubic-bezier(0.22, 1, 0.36, 1);
  --dur-fast: 120ms;
  --dur-base: 200ms;
  --dur-slow: 280ms;
}

.light {
  --bg-canvas: oklch(0.984 0.003 247);
  --bg-panel: oklch(1 0 0);
  --bg-elevated: oklch(1 0 0);
  --bg-subtle: oklch(0.955 0.008 250);

  --border-subtle: oklch(0 0 0 / 0.08);
  --border-strong: oklch(0 0 0 / 0.16);

  --text-primary: oklch(0.21 0.040 265);
  --text-secondary: oklch(0.45 0.037 257);
  --text-muted: oklch(0.52 0.040 257);

  --accent: oklch(0.51 0.23 277);
  --accent-text: oklch(0.47 0.22 277);
  --accent-soft: oklch(0.51 0.23 277 / 0.10);

  --status-critical: oklch(0.53 0.21 18);
  --status-critical-bg: oklch(0.53 0.21 18 / 0.10);
  --status-warn: oklch(0.53 0.12 70);
  --status-warn-bg: oklch(0.53 0.12 70 / 0.12);
  --status-safe: oklch(0.49 0.12 160);
  --status-safe-bg: oklch(0.49 0.12 160 / 0.10);

  --accent-nvidia: oklch(0.58 0.17 128);
  --accent-nebius: oklch(0.55 0.13 235);

  --series-1: #5252d8;
  --series-2: #c49800;
  --series-3: #c62685;
  --series-4: #da6600;
  --series-5: #0087ad;
  --series-6: #599305;

  /* Ramps run the other way on a light surface: darker is more */
  --heat-1: oklch(0.93 0.06 98);
  --heat-2: oklch(0.86 0.11 80);
  --heat-3: oklch(0.77 0.15 55);
  --heat-4: oklch(0.67 0.19 28);
  --heat-5: oklch(0.56 0.20 355);
  --heat-6: oklch(0.45 0.18 325);
  --heat-7: oklch(0.34 0.13 300);

  --cool-1: oklch(0.94 0.03 200);
  --cool-2: oklch(0.87 0.06 212);
  --cool-3: oklch(0.78 0.09 225);
  --cool-4: oklch(0.68 0.12 238);
  --cool-5: oklch(0.57 0.14 248);
  --cool-6: oklch(0.46 0.14 256);
  --cool-7: oklch(0.35 0.11 262);

  --div-neg-3: oklch(0.55 0.21 18);
  --div-neg-2: oklch(0.72 0.13 18);
  --div-neg-1: oklch(0.88 0.06 18);
  --div-pos-1: oklch(0.90 0.05 178);
  --div-pos-2: oklch(0.74 0.10 178);
  --div-pos-3: oklch(0.52 0.11 180);

  --ramp-ink-low: var(--text-primary);
  --ramp-ink-high: oklch(1 0 0);

  --scrim: oklch(0.21 0.04 265 / 0.4);
  --shadow-float: 0 0 0 1px var(--border-subtle), 0 1px 1px oklch(0 0 0 / 0.04),
    0 4px 8px oklch(0 0 0 / 0.05), 0 16px 32px oklch(0 0 0 / 0.07);
  --shadow-tile: 0 1px 2px oklch(0 0 0 / 0.04);
}
```

Tailwind names (colour classes that exist; anything else does nothing): `canvas, panel, elevated, subtle, paper, primary, secondary, muted, accent, accent-contrast, accent-text, accent-soft, critical, critical-bg, warn, warn-bg, safe, safe-bg, nvidia, nebius, series-1` to `series-6`, `series-none, lane-rowzero, lane-xgboost, lane-llm, heat-0` to `heat-7`, `cool-0` to `cool-7`, `div-neg-3, div-neg-2, div-neg-1, div-0, div-pos-1, div-pos-2, div-pos-3, ramp-ink-low, ramp-ink-high`; shadows `shadow-float, shadow-tile`.

Which job uses which token:

| Job | Tokens | Appears on |
|---|---|---|
| Interaction | `accent`, `accent-text`, `accent-soft` | the one filled button per view, switches, the active tab and its sliding underline, the selected row, focus rings, links |
| Provenance | `nvidia`, `nebius` | the engine badge dot, the Token Factory badge dot, the "Sent to" line under an evidence image |
| Status | `safe`, `warn`, `critical` and their `-bg` | State chips, the OOD threshold marks, notification icons, the drift-burst button outline, error and warning notes |
| Class identity | `series-1..6`, `series-none` | class dots and probability bars, the anchor class-balance bar, class legends. Safe classes (the policy's safe list) always wear `series-none`; the other classes take `series-1` upward in the policy's class order; a seventh risky class and beyond wear `series-none` and are named in the tooltip |
| Lane identity | `lane-*` | Arena lines, bars, lane tiles, confusion-matrix titles |
| Risk magnitude | `heat-*` | OOD cell, the risk map (value at risk per cell) |
| Neutral magnitude | `cool-*` | the class ribbon (probability), confusion matrices (share of the true class), latency histogram bars, column-quality bars |
| Gain or loss | `div-*` | the priced lever grid (Net ΔEV), ΔEV pills in the grid |

Ramps are stepped, not interpolated: a value maps to one of 7 steps over a domain the chart states in its legend. Text contrast is at least 4.5:1 and glyph contrast at least 3:1 on every surface in both themes.

Gradients are allowed in exactly three places, all data: the fill under an area line (series colour to transparent), a ramp legend, and the Connect drop field shader (2.6). No gradient washes, glows or glass behind panels or text.

### 2.2 Type

- **IBM Plex Sans** (variable, `@fontsource-variable/ibm-plex-sans`) for UI text.
- **JetBrains Mono** (variable, `@fontsource-variable/jetbrains-mono`) for every figure (`.num`, which also sets `font-variant-numeric: tabular-nums`) and for text quoted verbatim from a machine: SQL, row ids, hashes, column names, payload keys, model ids. IBM Plex Mono is removed.
- Scale (size/line-height, px): `micro` 11/16, `dense` 12/16, `base` 13/20, `title` 15/22, `figure` 20/28, `hero` 28/32, `display` 36/40. `display` appears once per screen at most (the inspector's Net ΔEV; the Arena winner's net saved).
- Weights 400, 500, 600 only. No uppercase, no letter-spacing on labels, no italics. Headings use `text-wrap: balance`. Prose stays under 72 characters a line.
- Figures: right-aligned in columns, sign always shown on deltas (`+$4,120`), units in `secondary` after the figure.

### 2.3 Space, shape, depth

- Spacing steps: 4, 8, 12, 16, 24, 32 px. Panel padding 16, gap between groups 24, inside a group 8, label to control 4.
- Fixed sizes: top bar 48, sub-toolbar 44, table row 32, left rail 288, inspector 400, overview band 216, notification panel 360 wide.
- Radius: `sm` 4 (bars, heat cells, inline tags), `md` 6 (buttons, inputs, chips), `lg` 10 (tiles, cards, popovers, modals), `full` (dots). Concentric: inner radius is outer radius minus the padding between them.
- Borders are 1 px alpha hairlines.
- **Tile**: the container for one chart or one repeated object. `--bg-panel` on canvas (or `--bg-elevated` on panel), one hairline, radius `lg`, `--shadow-tile`, padding 12. Header line: title in `dense` `secondary` at the left, its scope in `micro` `muted` at the right ("last 48 rows"). A tile never contains another tile.
- Floating layers (menu, popover, notification panel, modal, toast, overlay sheet) use `--bg-elevated` and `--shadow-float`. A modal or an overlay sheet dims the rest with the flat `--scrim` token; the content behind a sheet is inert, and a click on the scrim closes it.
- Icons: `lucide-react` only, 16 px, stroke 1.5, `currentColor`. No emoji anywhere.
- Evidence and sample images are shown unaltered on `--bg-paper` in a hairline frame.

**Widths.** Supported from 900 px to 1920 px (the app's own preview pane is about 900 px wide). `100dvh`. Nothing scrolls sideways and no label in a bar or button wraps at any supported width.

| Width | Left rail | Inspector | Overview band | Top bar |
|---|---|---|---|---|
| 1680 and up | open | docked | 4 tiles in a row | everything |
| 1180 to 1679 | closed by default; opened from its toolbar toggle it docks when the grid keeps its minimum width, otherwise it is a sheet from the left | docked | decided by the measured centre width (below) | everything |
| 900 to 1179 | overlay sheet from the left | overlay sheet from the right, opens when a row is selected | decided by the measured centre width (below) | engine badge is dot and latency only; Token Factory badge is its dot only; each dot has a tooltip naming it and its state |

The overview band decides its tiles from the measured width of the centre zone, never from the window: the KPI block always shows; the risk map, value-at-risk chart and class ribbon each need at least 200 px; when they do not all fit the class ribbon goes first, then value at risk. At 1440 px with the rail closed the centre is 1040 px and everything shows.

The decision grid gives up columns in a fixed order when it is narrow: Signals is left out when its track would be under 120 px (Rescue then takes the spare width, never under 120 px), and on a regression workspace P50 / P90 (112 px, three significant digits) goes next.

### 2.4 States every control and every screen has

- Control: rest, hover (`--bg-subtle`), focus-visible (2 px `--accent-text` ring, 2 px gap), active (`scale(0.97)`), disabled (`muted`, no hover), pending (label stays; a 12 px spinner fades in after 150 ms).
- Loading: flat `--bg-subtle` blocks of the final size, no shimmer. Charts load as their empty frame (axes and title), never as a spinner.
- Empty: one sentence and one action, left-aligned. A chart with no data shows its frame and one `muted` sentence inside it saying what will fill it ("Fills as rows are scored").
- **API unreachable** (the first request fails or the stream cannot connect): the shell stays; the centre shows one tile with the title "The API is not reachable", the address it tried in mono, a `Retry` button, and the line "Start the stack with `make dev`". No skeletons that never resolve. A system notification records it.
- **Token Factory not connected**: the Forensics tab, the Arena LLM lane and the Connect image path each show the API's own message in a note with the Nebius dot hollow. This is a designed state, not an error.
- Errors say what happened and what to do next; 429 shows the wait in seconds, 503 shows the API's message.

### 2.5 Words

- Sentence case everywhere. A button is a verb phrase naming what happens (`Approve and execute`); the result uses the same word (`Approved`).
- No exclamation marks, no middle-dot separators in metadata, no arrow appended to links or buttons, no label above content that the content already explains.
- `→` only for a real before-and-after (`entry_hub EWR → YYZ`).
- Plain names: "Drift burst", "Rescue", "Verified by SQL", "Teach", "Risk map", "Every option priced". Model and engine names verbatim in mono.

### 2.6 Motion

Libraries: `motion` (MIT; the engine under the Animate UI and Forge UI components the second brain names) for layout and presence animation; the browser's View Transitions API for the theme change; CSS for the rest; `@paper-design/shaders-react` (Apache-2.0) for one shader. The app is wrapped in `MotionConfig reducedMotion="user"`; under `prefers-reduced-motion` every item below is an instant change, the shader has speed 0 and the two loops stop.

Easing `--ease-out`; nothing is slower than 300 ms except the two loops and the shader. Exactly these exist:

1. **Fresh-row wash.** A row that arrived in the latest stream event has an `--accent-soft` background that fades out over 900 ms (CSS, driven by a `data-fresh` attribute from the stream state). Rows do not slide. Scrolling never replays it.
2. **Odometer.** KPI tile figures and the inspector's Net ΔEV roll digit by digit to the new value (250 ms).
3. **Sliding indicator.** The active top-bar tab underline and the inspector tab underline slide between tabs (shared layout); segmented controls slide their thumb.
4. **Presence.** Inspector content cross-fades when the selected row changes (120 ms). Overlay sheets slide in from their edge. The notification panel scales from 0.96 at the bell. Menus and popovers scale from their trigger. Modals fade and rise 8 px.
5. **Toast stack.** New toasts enter from below; older ones scale back and stack behind; hovering fans the stack out.
6. **Expand in place.** SQL pills, the Teach form, alternative actions, the anchor list and the payload grow from their own position.
7. **Check draw.** Approving draws a check in `--status-safe`; the drill result draws one when nothing was lost.
8. **Chart draw-in.** A chart that is computed once (Arena after a run, FinOps drill timeline, confusion matrices, the priced lever grid) draws in over 300 ms: lines by stroke, bars from the baseline, heat cells by a 120 ms fade staggered by column. Charts fed by the live stream (overview band) never animate their marks; Recharts `isAnimationActive` is `false` there.
9. **Theme wipe.** The new theme spreads in a circle from the toggle (View Transitions; browsers without it switch at once).
10. **Press.** Every button scales to 0.97 while held. Icon swaps (play and pause) cross-fade with a 4 px blur.
11. **Two loops, both meaning "live".** The stream indicator beside Play breathes while rows are arriving (2 s). An OOD cell at or above the policy's threshold has a ring that pulses (1.6 s). Nothing else loops.
12. **Drop field.** The Connect step 1 drop area is a slow dithered field (Paper Shaders, colours from `--accent` and `--accent-nebius` on `--bg-panel`); it speeds up while a file is dragged over it. This is the only shader in the app and it is not on a streaming screen.

### 2.7 Never

Decorative gradients, glows, glass or blur behind content; shadows on in-flow elements other than `--shadow-tile`; uppercase tracked labels; emoji; a sparkle icon for AI; zebra stripes; coloured left borders on notes; pills around things that are not states; tooltips that repeat a visible label; a centred empty state with a large icon; a dual-axis chart; a pie or radar chart; a rainbow ramp; a series colour used for text; a status colour used as a series; a simulated or placeholder data point; Tailwind palette classes (`text-slate-400`), default radii above `lg`, default shadows, `animate-*` utilities, and arbitrary values (`[...]`) for colour, radius or font size in screen code. ESLint enforces the class bans (`docs/07` §8).

### 2.8 Charts and heatmaps

Built from one kit in `apps/web/src/components/charts/` on Recharts 2 (line, area, bar) and plain SVG or CSS grid (heatmaps, sparklines, range bars). Styling takes its technique from Evil Charts (MIT, shadcn and Recharts): gradient area fills, dotted grid, rounded bar ends. Data shaping is pure functions in `apps/web/src/lib/` with unit tests.

- **Palette proof.** `validate_palette.js` from the data-viz skill, run on 2026-12-21: the six series in slot order pass every check on the dark panel (`#10141D`, worst adjacent colour-blind ΔE 16.0, normal-vision 19.8) and on white (17.7 and 20.7; `--series-2` is under 3:1 on white, so it always has a visible label). The three lane colours pass all-pairs in both themes (worst 10.2 dark, 12.5 light).
- **Marks.** Lines 2 px; markers at least 8 px and only where a point was measured; bars at most 24 px thick with 4 px rounded data ends on a flat baseline; a 2 px surface gap between adjacent fills and between heat cells; heat cells radius `sm`.
- **Chrome.** One y-axis. Gridlines are dotted hairlines in `--border-subtle`, horizontal only. Axis and legend text is `micro` `muted` in `.num` where numeric. No chart border beyond its tile.
- **Legend and labels.** Two or more series get a legend row above the plot (a 8 px dot and the name in `secondary`); up to four are also labelled at the line end. A single series has no legend. A ramp has a 7-step legend strip with the domain ends in figures.
- **Hover.** Every chart has it: a crosshair and tooltip on line and area; a per-mark tooltip on bars, cells and sparklines. Tooltips are floating layers; the hit target is larger than the mark. A heat cell or ribbon column that stands for one decision selects that row when clicked.
- **Reference lines.** Drawn at their true value on the true scale and labelled (OOD 0.55 and the policy's `ood_threshold`; where the zero-day rows start). The scale is never stretched to make data reach a line.
- **Unknowns.** A value the API reports as null is written "not measured" or "not configured" and has no mark; it is never drawn as zero.
- **Accessibility.** Each chart has an `aria-label` that states what it shows and a visually hidden table of its values.

The charts that exist:

| Chart | Screen | Form | Data (all from API responses) | Colour |
|---|---|---|---|---|
| KPI trend | `/` band | figure with sparkline, ×4 | `kpis` totals; sparkline from the decisions in the client | `accent-text` line |
| Risk map | `/` band | heatmap, 6 × 5 | x: top class probability, y: `ood_score`, cell: summed `value_at_risk_usd` of the rows in it; lines at 0.55 and `ood_threshold` | `heat-*` |
| Class ribbon | `/` band | heatmap, classes × last 48 rows | `class_probabilities` per decision; a column selects its row | `cool-*`, class dots in `series-*` |
| Value at risk | `/` band | area, last 48 rows | `value_at_risk_usd`; a marker on rows with a rescue, coloured by state | `accent-text` area, status markers |
| Anchor balance | `/` rail | one stacked bar | enabled anchors per class | `series-*` |
| OOD cell | `/` grid | a 28 × 14 heat cell and the figure | `ood_score` on the fixed domain 0 to 1 | `heat-*`; ring at or above the threshold |
| Every option priced | `/` inspector | heatmap of lever A × lever B (small multiples for a third lever; one row for a single lever) | `sweep` from `POST /what-if`: each cell's `delta_ev_usd`; the recommended cell is ringed; a cell sets the what-if | `div-*` |
| Risk before and after | `/` inspector | two-bar bullet | `p_safe`, `p_safe_after` | `critical` before, `safe` after |
| Class probabilities | `/` inspector | horizontal bars | `class_probabilities` | `series-*` |
| Forecast range | `/` inspector, regression workspaces | range bar with a median tick | `quantile_forecast` | `cool-5` |
| Rolling Macro-F1 | `/arena` | lines over test rows | `ArenaProgress.macro_f1` per lane | `lane-*`, zero-day line in `warn` |
| Cumulative net saved | `/arena` | area lines | `ArenaProgress.net_saved_usd` | `lane-*` |
| P95 latency, cost per 10,000 | `/arena` | horizontal bars | `LaneMetrics` | `lane-*` |
| Exposure caught and missed | `/arena` | one stacked bar per lane | `exposure_caught_usd`, `exposure_missed_usd` | `safe`, `critical` (status: it is an outcome) |
| Confusion matrix | `/arena` | heatmap per lane, true × predicted, counts in cells | `LaneMetrics.confusion` | `cool-*` by share of the true class |
| Latency distribution | `/finops` | histogram with P50 and P95 lines | `gpu_latency_ms` of the workspace's recent decisions | `cool-5` |
| Cost per 10,000 | `/finops` | horizontal bars | typed prices × measured time per row | `series-none`, the cheaper bar in `accent-text` |
| Drill timeline | `/finops` | one stacked horizontal bar | `flush_ms`, `restore_ms`, `refit_ms` | `cool-3, cool-5, cool-7` with direct labels |
| Column quality | `/connect` step 2 | two inline bars per column | `null_rate`, `cardinality` over `row_count` | `cool-4` |

### 2.9 Libraries checked before use (2026-12-21)

| Named in the second brain | Decision |
|---|---|
| Animate UI, Forge UI, Vengeance UI | Their engine, `motion` 15 (MIT), is used directly. `@animate-ui/react` itself needs a shadcn/Radix stack and has a non-standard licence, so it is not installed. |
| Paper Shaders | `@paper-design/shaders-react` 0.0.84 (Apache-2.0), one use (2.6 item 12). |
| Evil Charts | MIT, copy-in components for shadcn. Techniques ported onto the Recharts already installed; no shadcn added. |
| Transitions.dev, Hover.dev | Reference only; the transitions in 2.6 are written by hand. |
| Hallmark | A landing-page skill; not applicable to an app screen. Its list of tells is in 2.7. |
| Unslop | Not installed (a global agent plugin). Its nine passes (spacing, colour, icons, copy, type, layout, details, visuals, motion) are the review order in section 6. |
| Astryx | StyleX design system; would replace Tailwind. Not used. |
| 21st Magic MCP | Needs an account key. Not used. |

---

## 3. Navigation and Shell

### Top bar (48 px, sticky)
- **Left:** RowZero mark (a 16 px grid glyph with its first row filled in `--accent-text`) and the workspace switcher (workspaces from the API with icon and enabled-anchor count, then `Connect your data`).
- **Centre tabs:** `Command center` (`/`), `Arena` (`/arena`), `Connect data` (`/connect`), `FinOps` (`/finops`). The active tab is `primary` text; a 2 px `--accent-text` underline slides to it.
- **Right:**
  - **Engine badge**, labelled from `engine_used`: `kumo-tlp+kumo-tabular-large-cuda` is a filled `nvidia` dot and "NVIDIA GPU"; `kumo-tabular-small-cpu` is a ringed `nvidia` dot and "Kumo Tabular, CPU"; `cpu-dev-fallback` is a hollow `muted` dot and "Dev fallback"; any other value is shown verbatim in mono. Then the device name in `secondary` and the latency in `.num`. A `warn` chip "Failover" is added only when the worker's `tier` is not `primary`.
  - **Token Factory badge:** `nebius` dot and the two short model names when connected; hollow dot and "Token Factory not connected" when not.
  - **Notifications bell** with an unread count (3.1), theme toggle, `?` for the shortcuts modal. These three are always visible.
- **Ribbon:** one dismissible line under the bar on `/`, from 768 px.

### 3.1 Notification centre

One system for everything the app tells the visitor; the old toast region is removed.

- **What becomes a notification.** Only real events: the typed stream events (drift burst injected, rows scored that need review, rescues auto-executed, stream finished, stream error or reconnect, failover recovered), the results of the visitor's own actions (policy deployed with its measured ms, anchor taught with the F1 lift, action approved, workspace launched, drill finished), and system states (API unreachable, Token Factory not connected: recorded once per session, no toast).
- **Grouping.** The stream sends one row per event, so grouping is by kind: a new row merges into the newest notification of the same kind while that notification is unread ("6 rows need review, $1,840 at risk": the count goes up, the values are summed, the time is the latest, the first row is kept for `Show first row`), and its toast updates in place. Reading the panel closes the group. A burst is one notification. `Show first row` selects the row and opens the Rescue tab.
- **Kinds:** `risk` (warn or critical icon), `done` (safe icon), `system` (muted icon). Each has an icon in a tinted circle, a title, one line of detail, the time as `HH:MM:SS`, and at most one action.
- **Bell.** A dot-count badge in `accent` (max "9+"); `aria-label` states the unread count. Opens the panel: 360 px wide, up to 480 px tall, header "Notifications" with `Mark all read`, a four-segment filter (`All`, `Risk`, `Done`, `System`), the list newest first, and an empty sentence. Opening the panel marks what is shown as read. The newest 50 are kept, in memory, for the session.
- **Toasts.** `risk` and `done` notifications also appear as a toast at the bottom right: at most three visible, stacked (2.6 item 5), each leaves after 5 s (a CSS animation; hover pauses it), and a click on its action runs it. `system` notifications do not toast. Toasts sit in a polite live region.

### 3.2 Guide (the walkthrough)

For a visitor who opens the link cold, on a phone or a laptop, and has never seen the product. One card explains one part of the screen at a time, in plain words, and moves the app to that part.

- **Opens** by itself on a first visit (a `rowzero.guide` entry in local storage records that it was ended), from the `Guide` button in the top bar, and from any link that carries `?guide=1`.
- **The card.** `panel` surface, 1 px border, tile radius, popover shadow. Top line: the step count ("3 of 12", `.num`, `secondary`) and an `End tour` close button. Then the title (`title`, semibold) and one short paragraph (`body`). Bottom line: a segmented progress bar, one segment per step (the tour is a sequence, so the count is information), `Back` (ghost) and `Next` (filled); the last step's button reads `Done`.
- **Where it sits.** 768 px and wider: fixed at the bottom left, 380 px wide, 16 px from the edges, above the screen and below modals; toasts keep the bottom right. Narrower: it is the last row of the shell column, not an overlay, so the screen above it shrinks and nothing is covered; at most 40% of the viewport height, scrolling inside if the text is longer.
- **The target.** The part being explained gets a 2 px `--accent-text` outline with a 2 px offset and is scrolled into view. A step with no target (the first and the last) shows the card alone. A step on another screen navigates there first and keeps `?ws`.
- **Keys.** `→` and `←` move, `Esc` ends. The card is a non-modal dialog named "Guided tour"; its text is a polite live region; focus moves to `Next` when the tour opens and returns to the `Guide` button when it ends.
- **Motion.** The text cross-fades on a step change (2.6 timings); nothing else moves. With reduced motion the change is instant and scrolling is not smooth.
- **Words.** Each step says what the thing is and what it does for the visitor, in two or three sentences. It claims only what `docs/BENCHMARK_RESULTS.md` measured: the engine is named as it runs (CPU, not GPU, on a laptop), the forensic brief and the language-model lane are described as needing a Nebius key, and no step says the out-of-distribution score catches the drift burst (O-16).
- **Steps, in order:** what RowZero is; the workspace switcher; the stream controls; the overview band; the decision grid; the inspector (the tour selects the newest row if none is selected); anchors and policy; the notification bell; Arena; FinOps; Connect data; the close.

### 3.3 Narrow screens (under 768 px)

The product is a desk tool; a phone gets a usable reading view, not a second design.

- **Top bar** becomes two rows: the mark, the workspace switcher (its name truncates) and the bell, theme and `Guide` buttons; then the four tabs in one row, all four visible at 375 px (a narrower screen scrolls the row sideways with no visible scrollbar). The engine and Token Factory badges and the `?` button are not shown; FinOps states the engine and the Token Factory status in its Hardware tile.
- **Ribbon.** Not shown: its line does not fit and the key it names does not exist on a phone. The guide does its job.
- **Command center toolbar** wraps to two rows: the stream controls, then the execution mode and the `Overview` toggle (chevron only).
- **Overview band.** When not one chart fits beside the KPI block, the band is a strip that scrolls sideways inside its own frame, with all four tiles at a readable width.
- **Screens** stack to one column. The decision grid scrolls sideways inside its own frame; the inspector is the full-width sheet it already is.

---

## 4. Screens

### 4.1 Command center (`/`): four zones

```
top bar
sub-toolbar   [live] Pause  Inject drift burst  Reset stream      Shadow | Copilot | Autonomous      Overview ^
+--------+-------------------------------------------------------------+----------------------+
| rail   | OVERVIEW BAND (216 px, collapsible)                         | INSPECTOR (400)      |
| policy | [4 KPI tiles 2x2] [Risk map] [Class ribbon] [Value at risk] | Net ΔEV, before/after|
| anchor |-------------------------------------------------------------| Every option priced  |
| balance| DECISION GRID                                               | Actions (1 open)     |
| levers |                                                             | Probabilities, more  |
+--------+-------------------------------------------------------------+----------------------+
```

**Sub-toolbar (44 px).** Left: a live dot, `Play` / `Pause`, `Inject drift burst` (outline in `warn`), `Reset stream` (ghost; asks once). Middle: mode as a three-segment control. Right: `Overview` toggles the band; while the band is closed the four totals are printed here as one line of label-and-figure pairs.

**Overview band.** Four tiles (2.8): a 2 × 2 block of KPI tiles (`Rows scored`, `At risk`, `Executed`, `Net value saved`; the last is `accent-text` weight 600 and says on hover that it is the expected value of executed actions), the risk map, the class ribbon, the value-at-risk chart. Before any row is scored each tile shows its empty frame.

**Left rail (288 px).**
- Policy: the rule in at most four lines with `Edit` (opens the textarea in place) and `Deploy policy`.
- Anchors: the count ("32 of 32 on"), the class-balance bar with a legend, any unobserved classes in a warning note, and `Manage anchors`, which expands the list grouped by class (row id, source, switch). The list is closed by default.
- Levers: each lever with its options and editable unit costs, closed to one line per lever by default.

**Decision grid.** `@tanstack/react-table` with `@tanstack/react-virtual`, 32 px rows, sticky header in `micro` `muted`.
1. `Row`: id in mono.
2. `Signals`: key fields as whole `key value` pairs.
3. `Prediction`: class dot (2.1), class name, a 4 px probability bar in the class colour, the probability.
4. `P50 / P90`: regression workspaces only.
5. `OOD`: heat cell and figure (2.8); `warn` tick from 0.55, pulsing `critical` ring at or above `ood_threshold`. Thresholds are never adjusted in the client.
6. `Rescue`: the recommended change in mono and its Net ΔEV as a `div-*` chip.
7. `State`: a chip with icon: `Nominal` (muted, no fill), `Needs review` and `Logged` (warn), `No rescue` (critical), `Approved` and `Auto-executed` (safe, check).

The selected row is `--accent-soft` with a 2 px `--accent` bar at its left edge.

**Inspector (400 px), two tabs.**
- **Rescue**, top to bottom:
  1. Row id, State chip, value at risk.
  2. Net ΔEV of the recommended action in `display` with the before-and-after risk bullet under it. With no rescue: the reason, in words.
  3. **Every option priced**: the lever grid heatmap from the what-if sweep, with the measured sweep time and candidate count in the tile's scope line. Selecting a cell prices that combination (the same call the lever selects make); the selects stay under the grid for the keyboard.
  4. Actions: the recommended card open (changes, expected loss before and after, cost, Net ΔEV, the filled `Approve and execute` with its `Enter` hint); the alternatives as one-line rows that expand in place.
  5. Class probabilities; on a regression workspace, the forecast range.
  6. `Row payload` disclosure (keys in mono, masked fields tagged, the full note).
  7. `Override and teach`.
- **Forensics.** `Run forensics` (key `F`); the returned ledger as a vertical timeline (query number, hash, rows, time); headline, narrative, verified metric cards with their `Verified by SQL` pills that expand to the exact `SELECT`, rows scanned, time and result table; the evidence image with its "Sent to" line. The not-connected state is designed (2.4).

### 4.2 Arena (`/arena`)
- Controls in one row: workspace name, anchor budget (4, 8, 16, 32), `Include zero-day shift`, the filled `Run benchmark`.
- **Three lane tiles** in a row, each with its lane colour dot, name, one-line description, status, a progress bar while running, and when done four figures (Macro-F1, net saved, false alarms, P95). The lane with the highest net saved has its figure in `display`. A skipped lane shows the API's reason.
- **Past runs.** Every finished run is stored. On opening the screen the newest stored run for the workspace fills the lane tiles, the latency, cost and exposure tiles and the confusion matrices, with a line saying when it ran ("Showing the run from 21 Dec 2026, 18:40 UTC"). Then a `Past runs` tile, first in the charts grid while a stored run is shown and last otherwise, holds a learning curve (Macro-F1 against anchor budget, one line per lane that ran, the newest run at each budget) and a table of runs newest first (time, anchors, test rows, Macro-F1 and net saved per lane); choosing a row shows that run. The two rolling charts need a live run's progress events, so they are left out for a stored run; an empty frame is not worth the top of the screen.
- **Charts**, a two-column grid of tiles: Rolling Macro-F1; Cumulative net saved; P95 latency; Cost per 10,000 decisions; Exposure caught and missed; then one confusion matrix per lane that ran. Before the first run every tile shows its empty frame and the sentence "Run the benchmark to fill this".

### 4.3 Connect data (`/connect`)
One step at a time, one filled button each, a three-item progress line.
1. **Add data.** The drop field (2.6 item 12) for a CSV or Parquet file or an image; three sample images as thumbnails; "Uploaded images are sent to the model unredacted."
2. **Review schema.** The profiled columns as a table with a kind chip and the two column-quality bars; pick the target, the value-at-risk column and one to four levers with a cost per option. Personal-data columns are shown as masked, with no switch.
3. **Anchors and policy.** Name, class meanings and which are safe (each class shows the colour it will wear), the plain-English policy, then `Launch workspace`. A table's anchors come from its own target column and are shown as a class-balance bar over the read-only sample rows; an image's drafted rows are labelled inline.

### 4.4 FinOps (`/finops`)
A two-column grid of tiles.
- **Hardware:** engine, device, tier, VRAM (left out on a CPU), model ids, checkpoint store, last checkpoint. Fields the API does not report are omitted.
- **Latency distribution** over the workspace's recent decisions, with P50 and P95 computed from them and labelled as such.
- **Cost per 10,000 decisions:** two price inputs and the bars; CSV-in-prompt reads "Not measured" here.
- **Preemption drill:** `Simulate preemption`, then the timeline, the check, and the totals the API returns (anchors restored, bundles restored, whether anything was lost).

---

## 5. Keyboard Shortcuts

`Space` play or pause; `B` inject drift burst; `J` / `K` next or previous row; `Enter` approve the recommended action for the selected row; `O` open the Teach form; `F` run forensics; `N` open notifications; `?` shortcuts; `Esc` close. Shortcuts do nothing while focus is in an input, textarea, select or editable element, or while a modifier key is held.

---

## 6. Review Checklist

Run against screenshots at 900, 1280 and 1440 px in both themes, in the order of the nine passes.

1. **Spacing.** Every value is on the 4/8/12/16/24/32 scale; nested radii are concentric; no tile inside a tile.
2. **Colour.** Each hue on screen can be named by its job in 2.1. No status colour used as a series, no series colour on text. Text passes 4.5:1.
3. **Icons.** One family, 16 px, stroke 1.5; an icon beside every status word.
4. **Copy.** Sentence case, verb buttons, no label that repeats its content, no middle dots.
5. **Type.** Every figure is JetBrains Mono and does not shift when it updates; one `display` figure per screen; nothing under 11 px.
6. **Layout.** No sideways scroll and no wrapped label at 900, 1280, 1440. The first thing seen on `/` is the overview band, the second is the selected action's Net ΔEV, the third is the filled button. Exactly one filled button per view.
7. **Details.** Every chart has a title, a scope, a legend or direct labels, a hover, and an empty frame. Reference lines sit at their true values. With no Token Factory key, no CUDA and no API, every badge, tab and state reads as intended.
8. **Visuals.** Every mark traces to an API field in the table in 2.8. None of 2.7 appears.
9. **Motion.** Only the twelve items in 2.6; the grid shows the wash and nothing else; with reduced motion on, nothing moves.
