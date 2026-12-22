# Design System & Frontend Specification: RowZero 3.0

Third edition, 2026-12-21 UTC. This file is the single source for how the product looks, reads and moves. Where it and a brief disagree, this file wins. Every rule is written so it can be checked against a screenshot or the code.

- First edition: bare graphite. Rejected as generic and cluttered.
- Second edition: rich dark dashboard, 354 words and 301 clickable things on one screen. Rejected as far too much.
- Mock-up of 2026-12-21 (`docs/mockups/redesign.html`): one idea per screen. Look approved, but "extremely low things".
- **This edition is the middle:** the mock-up's look, names and calm, filled with real charts, figures and explanations.

## 1. Position

**Who and what for.** A judge with three minutes who has never seen the product. Then an operations lead at a shop, a clinic or a factory. Each screen answers one question, printed as its subtitle.

**The one idea: the data is the decoration.** Colour and movement belong to real measurements. Nothing is drawn to fill space.

**No number, mark or status appears that did not come from the API.** A figure computed in the browser says what it was computed over ("over 60 orders"). If something is not connected the screen says "Not connected". Savings are "expected", never money received.

### 1.1 How full a screen is

Measured at 1440×900 on what is visible without scrolling. `e2e/density.spec.ts` checks both ends.

| Kind of screen | Words | Figures | Clickable | Charts visible |
|---|---|---|---|---|
| Overview: Home, Results, Behind the scenes, Model workshop, Train your own AI | 160 to 340 | 25 to 90 | 45 or fewer | 3 to 6 |
| Table: Orders | 160 to 360 | 40 to 120 | 45 or fewer | 2 to 4 |
| Decision: Needs your OK, Automations, Watch it work | 140 to 320 | 15 to 70 | 45 or fewer | 1 to 3 |
| Public pages | 60 to 240 | 5 to 40 | 25 or fewer | 1 to 3 |

Scrolling down is fine and expected: a page is a column of titled sections. Nothing ever scrolls sideways.

### 1.2 Principles

1. **One question per screen, one filled button per view.**
2. **A section has a plain name, one line saying what it is for, then the content.** A stranger can read only the headings and know what the product does.
3. **Show, then tell.** Lead with the chart or the figure, then the sentence.
4. **Every chart explains itself** (section 5).
5. **Technical names live behind "For engineers".** Class names, column names, model ids, SQL and ids never appear outside it, except that "Built with" names NVIDIA and Nebius products.
6. **Never colour alone.** Every status has a word; every series has a label.
7. **Animate less what is used more.** Movement answers an action, shows a change in live data, or explains a sequence.
8. **At most two levels of opening.** A closed line opens in place; a panel or a dialog is the second level. Never a third.
9. **Undo or preview before anything leaves the building.** The exact message is shown before it is sent.

## 2. Tokens (`globals.css`, `tailwind.config.ts`)

Only these two files hold a colour literal. Tailwind's palette, radii, shadows and spacing are replaced, not extended.

- **Theme.** Light by default, dark on request, remembered. The data and status colours of the second edition stay (they passed the palette validator in both themes); the interface colours follow the rule below.
- **60, 30, 10** (asked for by the owner on 2026-12-21). The button must find the reader, not the other way round.

| Share | Job | Tokens | Where |
|---|---|---|---|
| 60 calm | the page | `canvas`, `panel`, `subtle` | background, cards, inputs |
| 30 support | structure: where am I, what is chosen | navy: `rail*` (the menu, dark in both themes), `accent`, `accent-text`, `accent-soft` | menu, selected row, tabs, links, switches, focus ring, progress, a tinted band behind the one thing a page is about |
| 10 accent | what to do next | amber: `action`, `action-contrast` (navy text), `action-edge` | the one main button of a view, and the count of what waits for you. Nothing else |

  At most one amber button is on screen at a time; a dialog's button replaces the page's. A second choice is a quiet button. A button that spends money or cannot be undone is amber too, and says the amount or the effect in its label. If a view has nothing to do, it has no amber.

  | Token | Light | Dark |
  |---|---|---|
  | `accent` | `oklch(0.38 0.115 266)` | `oklch(0.50 0.10 264)` |
  | `accent-text` | `oklch(0.38 0.115 266)` | `oklch(0.80 0.08 264)` |
  | `accent-soft` | `oklch(0.38 0.115 266 / 0.09)` | `oklch(0.62 0.10 264 / 0.20)` |
  | `action` | `oklch(0.80 0.16 74)` | `oklch(0.80 0.155 76)` |
  | `action-contrast` | `oklch(0.24 0.055 264)` | the same |
  | `action-edge` | `oklch(0.62 0.13 68)` | none needed |
  | `rail`, `rail-raised` | `oklch(0.27 0.062 264)`, `oklch(0.37 0.07 264)` | `oklch(0.175 0.022 265)`, `oklch(0.266 0.034 266)` |
  | `rail-text`, `rail-quiet` | `oklch(0.98 0.005 264)`, `oklch(0.84 0.03 262)` | `oklch(0.97 0.006 264)`, `oklch(0.74 0.03 261)` |

  Measured: button text 8.6:1, menu text at least 8.2:1, links at least 8.1:1, the button's edge 3.7:1 on white.
- **Warm means look here.** The amber button, the "waiting" status and the hot end of the risk ramp are one family on purpose. They stay apart by form: the button is a solid shape with a verb, a status is a word with an icon on a pale tint, risk is a mark in a chart with a scale.
- **Five jobs of colour, never mixed:** support (`accent*`, `rail*`), action (`action*`), status (`safe`, `warn`, `critical`, never as a solid fill), data (`series-*`, `heat-*`, `cool-*`, `div-*`), makers (`nvidia`, `nebius`, only beside their names). Lint allows `action` classes in `ui/Button.tsx` and `ui/CountBadge.tsx` only; the density test counts amber buttons on every screen and fails above one.
- **Colour follows the thing.** A problem keeps its colour on every screen: safe classes wear `series-none`, the others take `series-1` upward in the policy's class order. Order outcomes have fixed colours: started and approved `series-1`, waiting `series-2`, no fix worth it `series-4`, noted `series-5`, declined `series-3`, fine `series-none`.
- **Type.** IBM Plex Sans for everything, figures included, always with tabular numbers (`.num`). JetBrains Mono only for text quoted from a machine, inside "For engineers".

| Class | Size / line | Use |
|---|---|---|
| `micro` | 12/16 | axis text, time stamps |
| `dense` | 13/18 | chart notes, table cells, secondary lines |
| `base` | 14/21 | app text |
| `title` | 16/23, medium | chart findings, card titles |
| `figure` | 22/28, medium | figures in tiles |
| `hero` | 30/36, medium | page titles |
| `display` | 46/50, medium | front page headline only |
| `lede` | 18/28 | public page paragraphs |

- **Space.** 4, 8, 12, 16, 24, 32, 48, 72. Page padding 32 (16 on a phone). Between sections 32, inside a card 16.
- **Shape.** `sm` 4 bars and cells, `md` 8 buttons and inputs, `lg` 12 cards and dialogs, `full` dots and avatars.
- **Card.** Panel colour, one hairline, `lg`, padding 16. A card holds one chart or one repeated thing. Never a card in a card. Lists and forms sit on the page with hairlines, not in cards.
- **Icons.** Lucide, 16 or 20 px, stroke 1.5. No emoji, no sparkles for AI.
- **Contrast.** Text 4.5:1, marks 3:1, both themes.

## 3. The shells

### 3.1 The app (`/app/...`)

```
┌──────────┬───────────────────────────────────────────────────────────────┐
│ RowZero  │ Online orders ▾   Search or jump to…  ⌘K     ● Live  🔔 3  (AK)│  52 px
│          ├───────────────────────────────────────────────────────────────┤
│ Work     │ Page title                                      one button     │
│  Home    │ The question this screen answers, in one line                  │
│  Needs…3 │                                                                │
│  Orders  │  sections, each: name, one line, content                       │
│  Results │                                                                │
│  Ask     │                                                                │
│ Automate │                                                                │
│  Rules   │                                                                │
│  Models  │                                                                │
│  Apps    │                                                                │
│ Trust    │                                                                │
│  Proof   │                                                                │
│  Record  │                                                                │
│ ──────── │                                                                │
│ Team     │                                                                │
└──────────┴───────────────────────────────────────────────────────────────┘
```

- The menu drags between 200 and 300 px and folds to icons. A side panel drags between 360 and 760 px. Sizes are remembered. The handle works from the keyboard. `react-resizable-panels`.
- Only the page column scrolls; the menu and top bar stay.
- Menu groups and names:

| Group | Name | Address | Question |
|---|---|---|---|
| Work | Home | `/app` | What needs me, and what happened? |
| | Needs your OK | `/app/inbox` | What should I decide, and why? |
| | Orders (named for the business: patients, jobs, shipments) | `/app/orders` | What came in, what did it make of each one, and what if a value were different? |
| | Results | `/app/results` | Is it paying off, and what keeps going wrong? |
| | Ask for a screen | `/app/ask` | Can it show me exactly what I want to see? |
| Automate | Automations | `/app/automations` | What may it do alone, and what does it do from start to finish? |
| | Model workshop | `/app/models` | Can it learn from my data and get better by itself? |
| | Train your own AI | `/app/own-ai` | Can it build me an AI of my own for one job, and what would that cost? |
| | Connected apps | `/app/apps` | Where does it send work? |
| | Add your data | `/app/add` | Can I try it on my own table? |
| Trust | Does it work? | `/app/proof` | Is it better than the usual tools, and where is it not? |
| | Behind the scenes | `/app/record` | What did it do, step by step, and is everything running? |
| Account | Team and roles | `/app/team` | Who can do what? |
| | Your account | `/app/account` | My details, sessions, notifications |

- Phone (under 768 px): bottom bar with Home, Needs your OK, Results, Behind the scenes, More. Panels open as full sheets.
- Top bar: business switcher, search (`⌘K`, jumps to any page, order or action), live state, notifications, account menu (or "Sign in"). When everything is stopped a `warn` strip says so on every page, with "Start again".

### 3.2 The public site

Header: name, Watch it work, Who it is for, How it works, Is it running?, "Sign in", filled "Open the app". Footer: every page. Column 1120 px. Pages: `/`, `/watch`, `/for/[industry]`, `/ai/[slug]` (an AI someone opened to users), `/how-it-works`, `/help`, `/status`, `/privacy`, `/developers`, `/changes`, `/signin`, `/signup`, `/join/[token]`, not found, error.

### 3.3 Signing in

Nobody has to. A visitor is a **guest** and can use every demo business. Signing in adds a private space, a team and roles.

- Sign in, sign up, sign out, join by link, change password, see and end other sessions, delete the account.
- **"Try a ready-made team"** signs a visitor into a fresh sample team in one click, with three sample members, so roles can be tried without typing. "See it as" switches between them.
- Roles: Admin (everything), Approver (approve, decline, correct), Viewer (look only). A button a role cannot use is shown disabled with the reason as text, and the API refuses it as well.
- There is no password reset because the demo sends no email. The page says so.

### 3.4 Orders: the table that shows the data

The owner on 2026-12-21, about the first edition's table: "also need to see some data points and change things like earlier like the image but way decluttered and more better visuals looking easy on the eye, the old one was good but way too cluttered, ur current mockups also look good but way too nothing in them". What was good: real values, one look per order, live. What cluttered it: raw column names cut off with dots, every row equally loud, five coloured things per row, a word of jargon in every heading.

**The page,** top to bottom: title and one line; a band with two linked charts; the table; a side panel when an order is open.

1. **Linked charts.** "Every order by money and risk" (`Bubbles`: chance of going wrong across, money up, one dot per order) and "What kind of trouble" (`BarRows` by problem). Dragging a box over dots or choosing a bar filters the table and dims the rest in both; a line above the table says what is chosen and clears it.
2. **The table.** Rows 52 px (`Compact`: 40), hairlines only between rows, no vertical lines, no stripes. Six columns, plain headings:

| Heading | Cell | Quiet when |
|---|---|---|
| Order | what it is and its money: "Crypto voucher, $1,284"; under it number and time, muted | never |
| What stands out | up to two values outside the usual range, each as words with a `ValueStrip`: a 64 px line, a grey band for the usual range, a dot for this order: "4,511 km from home", "8 cards tried" | nothing is unusual: one muted line, "Nothing unusual" |
| Looks like | the problem in plain words, its dot, a 3 px bar and "91 in 100" | the order is fine: muted "Fine", no dot, no bar |
| How unusual | five small steps, filled to its level, in the `cool` ramp; word in the tooltip and for screen readers | two steps or fewer: muted |
| Best fix | "Face check, hold 15 min" and its worth, right-aligned: "+$49" | no fix: empty, not a dash |
| Status | one word from the outcome list; only "Needs you" wears the `warn` tint | muted for all others |

   - **Ordinary orders fold.** Three or more fine orders in a row become one 32 px line: "6 ordinary orders, $1,532 in all", with their dots on a strip; a click opens them. The switch "Show every order" is remembered.
   - New orders push in from the top, 250 ms, and the page never jumps while someone reads: if the table is scrolled, a line offers "3 new orders".
   - Column widths drag and are remembered. `j`, `k` and Enter work. Only visible rows are drawn.
   - The shown values come from "What stands out", never raw column names. "All values" in the side panel lists every one with its strip.
3. **The side panel**, four parts, one open at a time:
   - **Why.** `BarRows`: "If this were usual, the chance of trouble would be…", one bar per value, from `POST /why`. Real re-scores, not an explanation written by a language model.
   - **Change a value.** Every value as a control: a slider with the usual range drawn behind it, or choices for names. Moving one asks `POST /what-if` again after 250 ms. The bars of "Looks like" slide from old to new with the old one left as an outline, the best fix and its worth count to their new figures, and one line says what changed: "Under 420 km this would look fine". "Put back" undoes; "Teach it this" saves the row as an example after a preview. Nothing here changes the order itself, and the panel says so.
   - **Fixes compared.** Every fix with cost, chance and worth.
   - **Step by step.** The run of this order.

Shared pieces that know the product's words (`ValueStrip`, `ChanceBar`, `UnusualSteps`, `StatusWord`, `OrderLine`) live in `src/components/data/`, so Home (its newest six), Needs your OK and generated screens show an order the same way.

### 3.5 Old addresses

`/arena` → `/app/proof`, `/connect` → `/app/add`, `/finops` → `/app/record?tab=recovery`, `/?ws=x` keeps working on `/app?ws=x`.

## 4. Words

- Sentence case. Verbs on buttons. The result repeats the verb: "Approve" → "Approved".
- No exclamation marks, middle dots as separators, arrows on buttons, or labels above content that already explains itself.
- One label file per industry (`src/lib/labels/`) turns every stored name into plain words. A test fails when any class, column, value or fix has none. An uploaded table falls back to its own names with underscores removed.

| Stored | Shown |
|---|---|
| decision, row | the industry's noun: order, job, customer, shipment, batch, patient |
| value at risk | at stake |
| Delta-EV | worth (expected gain) |
| p_safe | chance it goes well |
| class | problem |
| lever, rescue action | fix |
| anchor | example |
| OOD score | how unusual it looks |
| shadow / copilot / autonomous | only watches / asks you first / acts alone up to $X |
| macro-F1 | score out of 100 |
| calibration | honesty: when it says 80, is it right 80 times? |
| trace, span | step by step, step |
| dataset version, curation | clean data, cleaning |
| synthetic rows | made-up rows |
| champion, challenger | the live model, a new model |
| shadow deployment | trial on past orders |
| cross-validation | checks |
| holdout | final exam |
| training | learning |
| AUROC on a hidden class | spots a new kind of problem |
| language model, LLM | an AI that reads and writes; "your own AI" for a trained one |
| base model | the model you start from |
| fine-tuning, LoRA | training |
| epoch | round |
| parameters | size, in billions ("4 billion") |
| train, validation, test split | learn from, try out on, final exam |
| auditor, verification | the referee |
| tokens | not shown; "about N words" |
| endpoint, deployment | open to users |
| scale to zero | asleep |

- Certainty words follow the number: under 60 "may be", 60 to 85 "probably", over 85 "very likely".
- "Started a fix", never "fixed", until the outcome is known. Rounded figures shown together add up.
- Guests see each other's actions as "A visitor". Names are shown only inside a team.

## 5. Charts

### 5.1 The chart card

`ChartCard` is the only way to put a chart on a screen. Its required props make an unexplained chart a type error.

| Part | Rule |
|---|---|
| **Finding** (title) | One sentence computed from the data: "Stolen gift cards put $4,120 at stake, more than everything else together". It comes from a pure function in `src/lib/findings/` with property tests: ties, zero, one row, negatives, empty |
| **What this shows** | One line, always visible |
| **How to read it** | One or two lines. Opens in place from "Explain this chart"; the page's "Explain every chart" switch opens all of them and is remembered |
| **Where the numbers come from** | Same place: the source and how many orders |
| **Full size** | Opens a dialog with the chart large, all three texts and the table |
| **Table** | Every chart has its values as a table, in the full-size view and for screen readers |
| **Empty** | The chart's frame and one sentence saying what will fill it |

### 5.2 Rules for marks

Lines 2 px. Bars 24 px or thinner with a rounded data end on a flat baseline. 2 px gap between neighbouring fills. One value axis per chart, ever. Dotted horizontal gridlines. Up to four series are labelled at the line, otherwise a legend row. Ramps have seven stated steps. Every mark has a tooltip with a target larger than the mark. An unknown value is written "not measured", never drawn as zero. Marks that stand for one order open that order. No pie, radar, gauge, 3D chart, rainbow or second axis. A ring is allowed for a share of a whole with at most three parts.

### 5.3 The forms

Built once in `src/components/charts/`, generic data in, no product words inside.

| Form | Component | Used for |
|---|---|---|
| Figure with trend | `FigureTile` | totals on Home, Results, Behind the scenes |
| 100 squares | `Squares` | how sure is it? |
| Ranked bars | `BarRows` | fixes, problems, steps, costs |
| Money steps | `Waterfall` | where the expected gain comes from |
| Before and after | `Slope` | correction, new model against live model |
| Position on a strip | `Strip` | how unusual is it? |
| Flow | `Flow` | where every order went |
| Area over time | `AreaTrend` | expected savings, busy times |
| Lines | `LineTrend` | learning curves, response time |
| Stacked areas | `StackedAreas` | outcomes by batch |
| Areas by size | `Treemap` | money at stake by problem and fix |
| Bubbles | `Bubbles` | chance against money, per order |
| Dots with a line you drag | `LimitDots` | what would start alone at this limit? |
| Heat grid | `Heatmap` | column value by problem, response time by hour, mix-ups |
| Histogram | `Histogram` | certainty, response time |
| Small multiples | `MiniTrends` | each problem over time |
| Honesty line | `HonestyLine` | stated certainty against how often it was right |
| Timeline of steps | `StepTimeline` | one order, step by step |
| Up and down bars | `UptimeBars` | is each part running? |
| Minute strip | `EventStrip` | what happened when |
| Map of dots | `DotMap` | groups of similar orders |
| Two shapes compared | `ShapePair` | real rows against made-up rows, per column |
| Ladder of scores | `ScoreLadder` | each model's score with its low and high end, the live one marked |
| Range | `RangeBar` | low, likely and high forecast |
| Connected boxes | `FlowGraph` | automation, model workshop, connected apps |
| Ring | `Ring` | a share with two or three parts |

### 5.4 3D

One place: the five-step path on the front page and Watch it work. Fixed-angle SVG, no 3D library. Orders travel along it as small blocks.

## 6. Motion

`motion` for layout and presence, CSS for the rest, View Transitions for the theme. Everything is instant under `prefers-reduced-motion`, and loops stop.

| What moves | How | Why |
|---|---|---|
| Page change | content fades and rises 6 px, 180 ms | shows where new content starts |
| Figures | count from the old value to the new, 500 ms | shows a change |
| Charts | draw once when first seen, 500 ms: lines by stroke, bars from the baseline, flows left to right, cells by column | shows the shape forming |
| Live marks | new marks slide in, others make room, 250 ms | shows what just arrived |
| Lists | items enter, leave and reorder in place, 220 ms | shows what was decided |
| Panel, dialog, menu, sheet | from their edge or trigger, 220 ms | shows where they came from |
| Orders on the path and flow lines | small blocks travel along the line while something is really running | shows work in progress |
| Step nodes (workshop, automations, one order) | fill as each step finishes; the active one breathes | shows progress |
| Approve | the button becomes a drawn check, then the item leaves | confirms |
| Notification | bell nudges once, toast slides in and stacks | draws attention once |
| Theme | spreads from the switch | delight, once |
| Skeletons | flat blocks, no shimmer | calm |

Eases: `--ease-out` for entering, linear for travel. Nothing the visitor waits for is slower than 300 ms; counting and drawing run beside use, never block it. Only live things loop.

## 7. States

- Control: rest, hover, focus (2 px ring), pressed (0.97), disabled with a reason, pending (label stays, spinner after 150 ms).
- Loading: blocks of the final size. Empty: one sentence and one action. Error: what happened and what to do next.
- API down: the shell stays, the page says so with "Try again".
- Needs a key: a normal state. Say what the part would do, that it is not connected, and who can connect it.
- Every list has loading, empty, error, one item, many items and very long names covered.

## 8. Accessibility and widths

390 to 1920 px, nothing sideways. Targets 32 px in the app, 44 on a phone. All flows work from the keyboard with visible focus. Dialogs trap and return focus. Live regions announce new approvals politely. One `h1` per page, headings in order. Forms have labels, errors tied to fields, and correct autocomplete names. `e2e/a11y.spec.ts` checks every page.

## 9. Code boundaries (enforced by ESLint)

- `src/lib` imports nothing above it. `src/hooks` and `src/state` import `lib`. `src/components/ui` and `charts` import those. A screen folder imports `ui`, `charts`, `shell` pieces it is given, never another screen folder. `src/app` only composes.
- `src/components/data` imports `ui`, `charts` and `lib`, and may be used by every screen folder.
- Screen folders: `site`, `watch`, `home`, `inbox`, `orders`, `results`, `ask`, `automations`, `models`, `own-ai`, `apps`, `add`, `proof`, `record`, `team`, `account`, `auth`.
- API calls only in `src/lib/api/client.ts`, called only from hooks and state. No `useEffect` in components. No timers outside the named hooks. No colour literals, palette classes, arbitrary values, uppercase, letter-spacing or italics.
- `@openuidev/*` is imported only in `src/components/ask/openui/`. Its development widget is replaced by a stub in `next.config.ts` and its install report is off in `.npmrc`.

## 10. Never

Decorative gradients, glows, glass or blur; coloured left borders on notes; a card grid of identical cards as a page; an all-caps label above a heading; a hero made of one big number; tooltips that repeat a visible label; a large icon in an empty state; simulated numbers; text in a series colour; a status colour as a series; an AI answer with a number nobody checked.
