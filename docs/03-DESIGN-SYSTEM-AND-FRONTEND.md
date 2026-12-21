# Design System & Frontend Specification: RowZero 3.0

Design system name: **Obsidian Dark Precision Command**. This file is the single source for how the UI looks, reads and moves. Where it and a brief disagree, this file wins. Every rule below is written so it can be checked against a screenshot or the code.

## 1. Design Position and First Principles

**Who and what for.** A judge with three minutes, on a laptop, lands in a live risk desk for tabular data. The interface has one job per screen: show which row needs a decision, what the rescue is worth in dollars, and that the number is verified.

**The one idea: hue means risk.** The interface is graphite and paper-white. Colour appears only when the data says something: amber for caution, red for critical, green for an action completed. A quiet grid that turns amber when a drift burst lands is the whole show; nothing else competes with it.

Kept from the original system: no login and no hero banner (`/` opens on `fintech_checkout`, dark, streaming at 900 ms, with one dismissible ribbon line), `tabular-nums` on every number, the 4-zone shell, clickable verified-SQL pills, and the three engine-badge states. No number or status is shown that did not come from an API response.

### 1.1 Principles (each one decides real choices)

1. **One question per screen, one primary button per view.** `/`: which row needs me and what is it worth. `/arena`: does it beat the baselines on few labels. `/connect`: what do I do next. `/finops`: what does it cost and does it survive preemption. The filled button is the answer to that question; everything else is ghost or text.
2. **Hierarchy from three levers only: weight, lightness, position.** Three text levels (`primary`, `secondary`, `muted`). Size changes only on the type scale in 2.2. If two things look equally important, one of them is wrong.
3. **Group with space, not boxes (Gestalt proximity).** Space inside a group is at most half the space between groups. A border is used only between shell zones and between table rows. No card inside a card.
4. **60-30-10.** About 60% canvas and panel, 30% text and hairlines, at most 10% hue, and that 10% is data.
5. **Colour less what occurs more.** The common state (nominal row, in-distribution score, idle control) has no hue. Only exceptions are coloured. Never colour alone: every coloured state also has a word or a shape.
6. **Animate less what is used more.** Stream rows, KPI counters and telemetry never animate. Motion answers a person's action and shows what changed.
7. **Fitts.** Click targets are at least 28 px tall with a 32 px hit area; the primary button sits where the eye already is (bottom of the selected action card).
8. **Hick and Miller.** At most 5 controls in a toolbar, 4 KPIs, 3 actions per card, 2 inspector tabs. Anything more goes behind a disclosure.
9. **Doherty.** Every click shows a pressed state at once; a pending state appears only if the call passes 150 ms (CSS `transition-delay`, no timer). Measured latency is shown as data, never faked.
10. **Postel.** Inputs accept `$1,200`, `1200` and ` 12.5 `; the UI always prints one clean format.
11. **Jakob.** Tables behave like tables: numbers right-aligned, `J`/`K` and arrow keys move, `Enter` confirms, `Esc` closes, focus is always visible.
12. **Data-ink.** Charts carry no chart junk: no legends where a direct label fits, no background fills, gridlines at hairline strength.

Sources for these rules, from the owner's second brain: "CSS polish rules for AI-built UIs" (verified), "UX laws and animation principles" (verified), "UI micro-interactions to ask AI for" (plausible; used only for 2.6).

---

## 2. Tokens and Craft Rules (`apps/web/src/app/globals.css`)

`globals.css` and `tailwind.config.ts` are the only files that may contain a colour literal (`#`, `oklch(`, `rgb(`, `hsl(`). Colours are built in OKLCH so lightness steps are perceptual. Tailwind classes map to these variables; opacity modifiers (`bg-x/50`) are not used on token colours, a tint is its own token.

### 2.1 Colour

```css
:root {
  /* Surfaces: depth by lightness, lighter is nearer */
  --bg-canvas: oklch(0.165 0.006 220);
  --bg-panel: oklch(0.195 0.007 220);
  --bg-elevated: oklch(0.23 0.008 220);   /* menus, modals, selected row */
  --bg-subtle: oklch(0.27 0.009 220);     /* hover, inputs, bar tracks */
  --bg-paper: oklch(0.985 0 0);           /* mat behind evidence images, both themes */

  --border-subtle: oklch(1 0 0 / 0.07);
  --border-strong: oklch(1 0 0 / 0.14);

  --text-primary: oklch(0.96 0.004 220);
  --text-secondary: oklch(0.76 0.008 220);
  --text-muted: oklch(0.66 0.01 220);

  /* Interaction is luminance, not hue */
  --accent: var(--text-primary);          /* primary button fill, active tab, selection bar, focus ring */
  --accent-contrast: var(--bg-canvas);    /* text on --accent */

  /* Hue is data */
  --status-critical: oklch(0.70 0.18 25);
  --status-critical-bg: oklch(0.70 0.18 25 / 0.14);
  --status-warn: oklch(0.81 0.14 80);
  --status-warn-bg: oklch(0.81 0.14 80 / 0.14);
  --status-safe: oklch(0.77 0.13 155);
  --status-safe-bg: oklch(0.77 0.13 155 / 0.13);

  /* Provenance marks: a 6 px dot beside a text label, nowhere else */
  --accent-nvidia: #76B900;               /* NVIDIA GPU produced this */
  --accent-nebius: oklch(0.80 0.10 215);  /* Nebius Token Factory produced this */

  --shadow-float: 0 0 0 1px var(--border-strong), 0 12px 32px oklch(0 0 0 / 0.5);

  --ease-out: cubic-bezier(0.22, 1, 0.36, 1);
  --dur-fast: 120ms;   /* hover, press, colour */
  --dur-base: 200ms;   /* popover, expand, tab content */
  --dur-slow: 280ms;   /* modal, check draw; nothing is slower */
}

.light {
  --bg-canvas: oklch(0.975 0.003 220);
  --bg-panel: oklch(0.995 0.001 220);
  --bg-elevated: oklch(1 0 0);
  --bg-subtle: oklch(0.945 0.004 220);

  --border-subtle: oklch(0 0 0 / 0.08);
  --border-strong: oklch(0 0 0 / 0.16);

  --text-primary: oklch(0.21 0.01 220);
  --text-secondary: oklch(0.42 0.01 220);
  --text-muted: oklch(0.51 0.01 220);

  --status-critical: oklch(0.53 0.20 25);
  --status-critical-bg: oklch(0.53 0.20 25 / 0.10);
  --status-warn: oklch(0.53 0.12 70);
  --status-warn-bg: oklch(0.53 0.12 70 / 0.12);
  --status-safe: oklch(0.49 0.12 155);
  --status-safe-bg: oklch(0.49 0.12 155 / 0.10);

  --accent-nvidia: oklch(0.58 0.17 128);
  --accent-nebius: oklch(0.55 0.11 220);

  --shadow-float: 0 0 0 1px var(--border-subtle), 0 1px 1px oklch(0 0 0 / 0.04),
    0 4px 8px oklch(0 0 0 / 0.05), 0 16px 32px oklch(0 0 0 / 0.07);
}
```

Where hue may appear, and nowhere else:

| Hue | Means | Appears on |
|---|---|---|
| `--status-warn` | caution, waiting on a person, degraded | State cell, OOD band 0.55 up to the policy's `ood_threshold`, the drift-burst button (outline), CPU-failover badge, warning notes |
| `--status-critical` | critical, value at risk with no rescue, failure | State cell, OOD at or above `ood_threshold`, the risk-before bar, error notes |
| `--status-safe` | an action completed | Approved and auto-executed states, the check mark, the F1 lift banner, a connected dot |
| `--accent-nvidia`, `--accent-nebius` | provenance | one 6 px dot in the engine badge (CUDA only) and the Token Factory badge (connected only) |

Text contrast is at least 4.5:1 and glyph contrast at least 3:1 on every surface in both themes.

### 2.2 Type

- **IBM Plex Sans** (variable, self-hosted from `@fontsource-variable/ibm-plex-sans`) for all UI text and all numbers. Its digits are one width by default; `.num` still sets `font-variant-numeric: tabular-nums`. The face comes from the world of tabulating machines, which is the subject.
- **IBM Plex Mono** (`@fontsource/ibm-plex-mono`, weights 400 and 500) only for text quoted verbatim from a machine: SQL, row ids, hashes, column names, payload keys, model ids. Mono is a meaning, not a style for small labels.
- Scale (size/line-height, px): `micro` 11/16, `dense` 12/16, `base` 13/20, `title` 15/22, `figure` 20/28, `hero` 28/32. Tailwind's default sizes are removed. `hero` is used once per screen at most.
- Weights 400, 500, 600 only. No uppercase, no letter-spacing on labels, no italics. Headings use `text-wrap: balance`. Lines of prose stay under 72 characters.
- Numbers: right-aligned in columns, sign always shown on deltas (`+$4,120`), units in `secondary` text after the figure.

### 2.3 Space, shape, depth

- Spacing steps: 4, 8, 12, 16, 24, 32 px. Panel padding 16, gap between groups 24, gap inside a group 8, label to control 4.
- Fixed sizes: top bar 48, sub-toolbar 44, table row 32, left rail 288, inspector 400.
- Radius: `sm` 4 (bars, inline tags), `md` 6 (buttons, inputs, pills), `lg` 10 (cards, popovers, modals), `full` (dots). Concentric: an inner radius is the outer radius minus the padding between them. Shell zones and table cells have no radius.
- Borders are 1 px alpha hairlines. Zones are separated by one hairline, never by a gap plus two borders.
- Depth: in-flow elements never have a shadow. Floating layers (menu, popover, modal, toast) use `--bg-elevated` plus `--shadow-float`. A modal dims the rest with a flat scrim; no blur.
- Cards exist only for discrete repeated objects (a rescue action, an anchor, a verified metric). A card is `--bg-panel` on canvas or `--bg-elevated` on panel, one hairline, radius `lg`, padding 12.
- Evidence and sample images are shown unaltered on `--bg-paper` inside a hairline frame, radius `md`, with a caption below.
- Icons: `lucide-react` only, 16 px, stroke 1.5, `currentColor`. An icon appears where it replaces or disambiguates a word, never as decoration beside a heading. Triangle icons (play) are nudged 1 px right for optical centring. No emoji anywhere in the UI.
- Layout uses `100dvh`. Below 1440 px the left rail starts collapsed; below 1024 px the inspector opens as an overlay sheet. Nothing scrolls sideways at 1280 px (rail closed) or 1440 px (rail open), and no label in a bar or button ever wraps. The decision grid gives up columns in a fixed order when it is narrow: Signals is left out when its track would be under 120 px (Rescue then takes the spare width, never under 120 px), and on a regression workspace P50 / P90 (112 px, three significant digits) goes next. Below 1280 px the top bar drops the Token Factory status and the totals line keeps only Net value saved, so the theme and help buttons stay reachable down to 1024 px.
- Scroll containers that overflow horizontally fade their edges with a mask instead of showing a hard cut.

### 2.4 States every control has

Rest, hover (`--bg-subtle`), focus-visible (2 px `--accent` ring with a 2 px gap), active (`scale(0.97)`, `--dur-fast`), disabled (`muted` text, no hover), pending (label stays, a 12 px spinner fades in after 150 ms). Loading shows flat `--bg-subtle` blocks of the final size, no shimmer. Empty states are one sentence and one action, left-aligned, no illustration. Errors say what happened and what to do next; 429 shows the wait in seconds, 503 shows the API's own message.

### 2.5 Words

- Sentence case everywhere. A button is a verb phrase naming what happens (`Approve and execute`, not `Submit`); the result uses the same word (`Approved`).
- No exclamation marks, no middle-dot or bullet separators in metadata (use spacing and weight), no arrow appended to links or buttons, no label above content that the content already explains.
- The arrow `→` is used only for a real before-and-after (`entry_hub EWR → YYZ`).
- Plain names: "Drift burst", "Rescue", "Verified by SQL", "Teach". Model and engine names appear verbatim in mono.

### 2.6 Motion (CSS only, `prefers-reduced-motion` turns all of it off)

Easing `--ease-out`, durations from the tokens. Exactly these interactions exist:

1. **Check draw:** approving an action draws a check in `--status-safe` (`--dur-slow`) on the button, which then reads `Approved`.
2. **Expand in place:** a verified-SQL pill, the Teach form and disclosure rows grow from their own position (`grid-template-rows` 0fr to 1fr, `--dur-base`); nothing is swapped for something else.
3. **Origin-aware layers:** menus and popovers scale from 0.96 with `transform-origin` at their trigger (`--dur-base`); modals fade and rise 8 px (`--dur-slow`).
4. **Icon swap:** play and pause cross-fade with a 4 px blur (`--dur-fast`).
5. **Press:** every button scales to 0.97 while held.

Nothing loops, nothing pulses, nothing slides in on load, and nothing in the stream grid animates.

### 2.7 Never

Gradients of any kind; glows; blur and glass; shadows on in-flow elements; purple or indigo; uppercase tracked labels; emoji; a sparkle icon for AI; KPI cards in a row; zebra stripes; coloured left borders on notes; pills around things that are not states; tooltips that repeat a visible label; centred empty states with a large icon; Tailwind palette classes (`text-slate-400`), default radii above `lg`, default shadows, `animate-*` utilities, and arbitrary values (`[...]`) for colour, radius or font size in screen code. ESLint enforces the class bans (see `docs/07` §8).

---

## 3. Navigation and Shell

### Top bar (48 px, sticky)
- **Left:** RowZero mark (a 16 px grid glyph with its first row filled, in `--accent`) and the workspace switcher: a menu of the workspaces from the API, each with its icon and enabled-anchor count, then `Connect your data`, which goes to `/connect`.
- **Centre tabs:** `Command center` (`/`), `Arena` (`/arena`), `Connect data` (`/connect`), `FinOps` (`/finops`). The active tab is `primary` text with a 2 px `--accent` underline; the rest are `secondary`.
- **Right:**
  - Engine badge, taken from `engine_used` and nothing else: dot, label, device name in `secondary`, latency in `.num`. `kumo-tlp+kumo-tabular-large-cuda`: `--accent-nvidia` dot, "NVIDIA GPU". `kumo-tabular-small-cpu`: `--status-warn` dot, "CPU failover, degraded". `cpu-dev-fallback`: hollow `muted` dot, "Dev fallback". Any other value is shown verbatim in the muted style.
  - Token Factory badge: `--accent-nebius` dot and the two short model names when connected; hollow `muted` dot and "Token Factory not connected" when not.
  - Theme toggle and a `?` button that opens the shortcuts modal.
- **Ribbon:** one dismissible line under the bar on `/` saying what the page is and that `B` injects a drift burst.

---

## 4. Screens

### 4.1 Command center (`/`): four zones

**Sub-toolbar (44 px).**
- Left: `Play` / `Pause` (one button, icon swap), `Inject drift burst` (outline in `--status-warn`), `Reset stream` (ghost; asks once, since it clears the shared stream's decisions). When the stream is finished the play button reads `Replay`; the stream is never reset automatically.
- Middle: mode as a three-segment control: `Shadow`, `Copilot`, `Autonomous`; the autonomous segment shows the policy's auto-approve limit.
- Right: four label-and-figure pairs in one line from `workspace_kpis`: `Rows scored`, `At risk`, `Executed`, `Net value saved`. Only the last is `primary` weight 600; it is a total, printed unsigned, of the expected value of the actions marked executed, and its label says so on hover.

**Left rail (288 px, collapsible): policy and anchors.**
- Policy: a textarea with the workspace's plain-English rule, `@column` names set in mono, and `Deploy policy`; the toast reports the measured time from the response.
- Anchors: a plain list, one 40 px hairline row per anchor (not cards) with row id (mono), class, source (`Seed` or `Operator`), and a switch that calls the anchor toggle route. A refusal (409) shows the worker's reason and leaves the switch as it was. Unobserved classes from telemetry are listed in a warning note above the list.
- Levers: each lever column with its allowed options and an editable unit cost.

**Centre (fills the rest): live decision grid.** `@tanstack/react-table` with `@tanstack/react-virtual`, 32 px rows, hairline row rules, sticky header in `micro` `muted` text. Columns:
1. `Row`: id in mono.
2. `Signals`: key fields as whole `key value` pairs; this is the only column that gives up width, and it drops pairs that do not fit instead of cutting one. The free-text note is shown in the inspector.
3. `Prediction`: class name and a 4 px probability bar (neutral fill) with the probability in `.num`.
4. `P50 / P90`: only when the workspace has a regression target.
5. `OOD`: `ood_score` in `.num` with a dot: hollow below 0.55, `--status-warn` from 0.55 up to the policy's `ood_threshold`, `--status-critical` filled with a ring at or above it. Thresholds are never adjusted in the client.
6. `Rescue`: the recommended action's change in mono and its net ΔEV, right-aligned, signed, weight 600.
7. `State`, from `execution_status`: `Nominal` (muted, no hue), `Needs review` and `Logged` (warn), `No rescue` (critical), `Approved` and `Auto-executed` (safe, with a check).

The selected row is `--bg-elevated` with a 2 px `--accent` bar at its left edge.

**Right inspector (400 px), two tabs.** Updates on row click and on `J`/`K`.
- **Rescue.**
  - Top: the row id, its state, value at risk, and the recommended action's net ΔEV as the screen's one `hero` figure.
  - Payload as key-value rows (keys in mono; a masked field shows a small `masked` tag) and the full note.
  - Class probabilities as horizontal bars with figures.
  - Up to three action cards: the lever changes (`entry_hub EWR → YYZ`), a risk bar before and after, three figures (`Expected loss` before and after, `Action cost`, `Net ΔEV`). The first card carries the screen's only filled button, `Approve and execute`, with the `Enter` hint; the other two have ghost `Approve` buttons.
  - What-if: one select per lever; a change calls `POST /what-if` and shows the new risk, ΔEV and the measured latency in ms.
  - Teach: `Override and teach` opens in place a class select and a one-line reason; on success a banner shows the holdout Macro-F1 before, after and the lift from the response.
- **Forensics.**
  - `Run forensics` (key `F`). With no Token Factory key the tab says so and shows the API's message; that state must look deliberate.
  - After the call returns, the trace is listed from the returned ledger (query number, hash, rows, time); it is not simulated while waiting.
  - Headline, narrative, and verified metric cards. Each has a pill `Verified by SQL` with the query hash in mono; it expands in place to the exact `SELECT`, rows scanned, time and a small result table. A withheld narrative shows the reason from the API.
  - Evidence image, when the row has one, on `--bg-paper` with its caption and, once forensics has run, the line "Sent to" plus the model id.

### 4.2 Arena (`/arena`)
- Controls in one row: the active workspace's name (the top bar switches it), anchor budget as a four-segment control (4, 8, 16, 32), a switch `Include zero-day shift`, and the filled button `Run benchmark`.
- Three lanes, run one after another: `Cold-start XGBoost`, `CSV-in-prompt LLM`, `RowZero`. The lane rows are on screen before the first run (status `Not run`). Each shows its progress and, when done or skipped, its figures; a skipped lane shows the API's reason.
- Two line charts (Recharts, colours as `var(--token)`): rolling Macro-F1 and cumulative net dollars over the test rows, each with a dashed `--status-warn` line and label where the zero-day rows start. RowZero is the one bright line (`--text-primary`, 2 px); the two baselines are `--text-muted`, told apart by dash pattern and a direct label at the line's end (labels never overlap). A dot marks each measured point, because the API reports progress every 25 rows. No legend box, no filled areas, hairline gridlines, axis figures in `.num`.
- P95 latency per row and cost per 10,000 decisions are one figure per lane, so they are horizontal bars with the figure as a direct label. A figure the API reports as unknown is written "not measured" or "not configured", never drawn as zero; when no lane has a cost, one sentence replaces the bars.

### 4.3 Connect data (`/connect`)
One step visible at a time, each with one filled button; a three-item progress line names the steps.
1. **Add data.** Drop a CSV or Parquet file, or an image of a table, dashboard or policy memo; three sample images are one click away as small thumbnails. Under the drop area: "Uploaded images are sent to the model unredacted." A Postgres connection is not offered. Without a Token Factory key the image path shows the API's message; tables still work.
2. **Review schema.** The profiled columns as a table: target column, value-at-risk column, one to four lever columns. Each lever lists its options (the column's values, from the profile) with a cost per row for each. Personal-data columns are always masked on the server; the table shows which, with no switch.
3. **Anchors and policy.** Name the workspace, say what each class means and which are safe, write the plain-English policy, then `Launch workspace`, which opens `/` on the new workspace. For a table the anchors are taken from the file's own target column (up to 32, class by class) and the step shows the sample rows read-only. For an image the visitor labels at least two of the drafted rows in an inline table.

### 4.4 FinOps (`/finops`)
Three settings-style rows: title and one sentence at the left, content at the right.
- Hardware: engine, device, tier, VRAM (left out on a CPU), model ids, checkpoint store, last checkpoint, all from `/health` and telemetry. Fields the API does not report are omitted, not zero-filled.
- Cost per 10,000 decisions: Spot and On-Demand, computed from prices the visitor types and the measured time per row, shown beside the result. CSV-in-prompt reads "Not measured" here; the Arena reports it when a Token Factory key and prices are configured.
- Preemption drill: `Simulate preemption` flushes the anchors to the object store, reloads the worker from the checkpoint and shows the recovery timeline in ms as a horizontal bar per step, then the totals the API returns (anchors restored, bundles restored, whether anything was lost).

---

## 5. Keyboard Shortcuts

`Space` play or pause; `B` inject drift burst; `J` / `K` next or previous row; `Enter` approve the recommended action for the selected row; `O` open the Teach form; `F` run forensics; `?` shortcuts; `Esc` close. Shortcuts do nothing while focus is in an input, textarea, select or editable element, or while a modifier key is held.

---

## 6. Review Checklist (run against screenshots at 1280 and 1440 px, both themes)

- Squint test: the first thing seen on `/` is the selected action's net ΔEV, the second is the filled button.
- Count the hues on screen with a nominal stream: zero besides provenance dots. After a burst: only amber, red and green, each beside a word.
- Exactly one filled button per view.
- No text below 11 px; no more than three text colours in any panel.
- Every number is right-aligned in its column and does not shift when it updates.
- Every spacing value is on the 4/8/12/16/24/32 scale; nested radii are concentric.
- Nothing moves unless the pointer or a key caused it.
- Tab through the page: the focus ring is visible on every control and the order follows reading order.
- With no Token Factory key and no CUDA, every badge, tab and empty state reads as intended, not broken.
- None of 2.7 appears.
