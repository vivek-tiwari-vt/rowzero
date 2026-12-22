> Replaced: this is the plan as approved on 2026-12-21; what is built now is described in `docs/03-DESIGN-SYSTEM-AND-FRONTEND.md` and `docs/09-PLATFORM-SPEC.md`.
# Redesign Plan: Calm Screens, Explained Charts, Real Automation, Nothing Hidden

Status: **approved 2026-12-21 UTC, Stage A being built.** Mock-up: `docs/mockups/redesign.html`.

Changes made at and after approval, which win over the text below:

- **Fuller screens.** The mock-up was too empty and the old home too full. The new range is in `docs/03` 1.1: overview screens show three to six different charts.
- **More kinds of charts** (`docs/03` 5.3), more explanation, more movement (`docs/03` 6).
- **Accounts, teams and roles, notifications, connections, full observability**: `docs/09` sections 2 to 4. Nobody has to sign in.
- **Screens written by AI** with OpenUI: `docs/09` section 8.
- **A model workshop**: clean the data, make extra rows, train many kinds of model for several jobs, compare, and go live in one click; and **workflows** that do it all by themselves: `docs/09` sections 6 and 7.
- **Train your own AI** (asked for on 2026-12-21): a separate feature that builds a small language model for one job, from gathering examples to opening it to users. Any Hugging Face model, trained on a rented NVIDIA GPU at Nebius, with the cost shown before anything is spent and a referee that blocks made-up scores: `docs/09` section 9. Everything but the GPU run works without a key.
- Task A5's own recorder comes now; sending steps to Nebius Tracing stays in Stage C.

## 1. Overview

Turn RowZero from one crowded dashboard into a full website: a public front page, a calm app where each screen answers one question and every chart explains itself, and a "Behind the scenes" area that shows every step it took. "Approve" does real work in outside apps. A judge who has never seen it should understand it from the first screen, and see one order go from arrived to fixed without help.

### What you asked for, and where it lands

| You said | What the plan does |
|---|---|
| Too much on one screen | One question per screen. Today's home shows 354 words, 162 numbers and 301 clickable things at 1440×900. The mock-up's front page shows 128, 0 and 11. |
| Sections in layman language | Names a shop owner would use (section 2). Technical names live only under "For engineers". |
| Explain what the graphs mean | Every chart carries a title that states the finding, "What this shows", "How to read it", and where the numbers come from. A chart without them does not compile. |
| Many more graphs | 22 charts, spread over the screens so no screen shows more than two at once (section 5). |
| Size adjustable | The menu and the side panel drag wider or narrower and remember it. Every chart opens full size. |
| Fully agentic | Approve changes the order and tells the team, in real apps. Under a money limit you set, it acts alone. It checks results, learns, and explains its own slow runs (section 3). |
| 3D | One fixed-angle 3D path of the five steps, drawn in SVG. No 3D data charts: they are harder to read, and the 3D library adds about 186 kB before any scene. |
| Side panels | The order opens in a panel beside the list, never on top of it on a desktop. |
| Composio, Tavily | Composio is on the main path. Tavily is a news watcher, built last (section 3). |
| Easy for judges | One button on the first screen: "Run it live". No sign-in. |
| In-depth observability, shown on the site | "Behind the scenes": a timeline for every order, what each AI call read and wrote, what is running, and a searchable record (section 4). |
| Something from Nebius or NVIDIA | Nebius Tracing keeps the record. Nemotron explains slow or odd runs. Nebius hosts the site and the model (section 4). |
| Landing, home and other pages | A front page, six industry pages, help, status, privacy, developer and change pages, plus the app (section 2). |

## 2. The pages

**The public site** (no sign-in, loads fast, works on a phone)

| Page | What it is for |
|---|---|
| Front page (`/`) | One sentence, one button, the five-step path. Below: how it works, who it is for, the proof, what it is built with |
| Watch it work (`/watch`) | One order, five steps, live |
| Who it is for (`/for/[industry]`) | Six pages built from one template: the problem, a real example, "Try it" |
| Words explained (`/help`) | Every term and every chart, in plain words |
| Is it running? (`/status`) | Live state of each part, and the last 24 hours |
| Your data (`/privacy`) | What is hidden, what is stored, what is sent out |
| For developers (`/developers`) | How to run it, the API, how it is built |
| What changed (`/changes`) | Dated list |
| Not found, and something went wrong | Say what happened and where to go next |

**The app**

| Menu name | The question it answers | Replaces |
|---|---|---|
| Home (`/app`) | What needs me, and what happened while I was away? | the crowded first screen |
| Needs your OK (`/app/inbox`) | What should I decide, and why? | grid, inspector, rail |
| Results (`/app/results`) | Is it paying off, and what keeps going wrong? | overview band |
| Your rules (`/app/rules`) | How much may it do alone, and what does it look for? | mode switch, policy editor, examples list |
| Does it work? (`/app/proof`) | Is it better than the usual tools, and where does it fall short? | Arena, FinOps |
| Behind the scenes (`/app/record`) | What did it do, step by step, and is everything running? | nothing today |
| Connected apps (`/app/apps`) | Where does it send work, and what may it do there? | nothing today |
| Add your own data (`/app/add`) | Can I try it on my own table? | Connect data |

`/arena`, `/connect` and `/finops` redirect to their new homes.

**Watch it work.** Five steps, one order: it arrives, it gets checked, fixes get priced, you approve, it learns. It stops at step four until the visitor decides. It ends with a receipt and "Let it handle the next 20 alone".

**Sign-in.** Judges never need one. If you want accounts, signing in only saves a visitor's own data and settings; the demo stays open to everyone. This is question 5.

**Needs your OK.** A short list and a resizable side panel (440 px, 340 to 720). The panel shows what might go wrong, what it suggests, what it costs, and exactly what will happen. Everything else is a closed line: all fixes compared, how sure it is, what it looked at, investigate, for engineers.

**Words.** One label file per industry turns stored names into plain ones: `credential_stuffing_ato` reads "Someone may be using another person's account", `biometric_3ds` reads "Fingerprint or face check". Also: value at risk → "at stake"; Delta-EV → "worth"; OOD → "looks unusual"; anchor → "example"; copilot → "asks you first"; autonomous → "acts alone up to $X"; macro-F1 → "score"; trace → "step by step". Certainty words follow the number: under 60 "may be", 60 to 85 "probably", over 85 "very likely". It says "started a fix", never "fixed", until the outcome is known. Rounded figures shown together must add up.

## 3. Making it act

Today "Approve" only changes a word in our own database. That is the main reason it does not feel automated.

| Automation | What the visitor sees | Needs |
|---|---|---|
| Changes the order | The order's line in the demo shop's public order book (a Google Sheet) turns to "On hold, face check asked" | Composio key, throwaway Google account |
| Tells the team | A to-do on a public GitHub list, with a link to it | Composio key, throwaway GitHub account |
| Handles the next 20 alone | Orders stream in; each fix is started, sent to you, or skipped, with the reason | nothing |
| Keeps to your limit | Drag the money limit and see which past fixes would have started alone | nothing |
| Learns from the outcome | Score before and after each correction, including when it gets worse | nothing |
| Picks the right action | Nemotron chooses among the allowed actions and writes the to-do; each number is checked first | Nebius key |
| Investigates | A short report where every number opens its query (built, waiting for the key) | Nebius key |
| Reads photos | Nemotron 3.5 Super VL reads a delivery photo or a damaged-part photo and it changes the decision | Nebius key |
| Watches itself | When a step is slow or fails, Nemotron says why and what it did about it | Nebius key |
| Books a follow-up | A calendar entry for fixes that need a visit or a call | Composio key |
| Takes orders from a sheet | A new row in the order book is checked by itself | Composio key; stretch |
| Watches the news | "Official source reports a new scam", quoted and linked, with a rule change you accept or refuse | Tavily key |

> **As built (2026-12-22):** [docs/09, section 10](09-PLATFORM-SPEC.md#10-outside-apps-web-search-and-nebius-tracing) says what the apps do today and wins over this section. Different from this plan: our own code allows the four messages, because Composio's list of tools does not limit direct calls; found pages offer one kind of rule only; taking orders from a sheet was not built.

The order book matters most. A to-do alone does not fix anything; a visible change to the order does. A real shop would plug its own order system in at the same place. Composio's docs list the action we need (`GOOGLESHEETS_VALUES_UPDATE`), but we have not run it yet: task B1 does that first. If it fails, we add a status line with the append action instead.

Rules for all of them:

- Demo accounts only, made by you, already connected on our server, so judges never sign in.
- A fixed list of allowed actions, enforced by Composio and by us. It can change an order's status and add a to-do; it cannot delete anything.
- The visitor sees the exact text before it goes. Visitor input never reaches a public sheet or list: templates are filled from our own data only.
- One decision sends to one app once, however many times it is clicked or retried.
- Hourly and daily caps, and one switch that stops everything.
- What one visitor uploads is never shown to another, in the lists, the record or the download. **Today it is: a table uploaded on the public link appears for everyone.**
- If an app is not connected, the screen says "Not connected". Nothing pretends to have been sent.

**How far alone can it go?** Measured on the running demo (latest 50 rows per industry, today's $25 limit):

| Industry | Fixes suggested | Would run alone at $25 | Suggested limit |
|---|---|---|---|
| Online orders | 13 | 10 | $25 |
| GPU jobs | 27 | 27 | $25 |
| Subscriptions | 10 | 1 | $250 (3 run alone) |
| Shipping | 20 | 0 | $200 (2 run alone) |
| Factory batches | 4 | 0 | $200 (4 run alone) |
| Hospital discharge | 12 | 0 | always asks |

**Prizes.** The rules allow one main prize and one bonus prize per project. Bonus values: NVIDIA $5,000 cash (needs meaningful use of Nemotron 3.5 Super VL), Tavily $5,000 in Tavily credits, Composio one year of Pro plus $4,000 credits. We can enter for all three and win one. Composio goes first because it fixes the product, not because of the prize.

## 4. Nothing hidden: observability

Today the API writes no logs of its own and stores one timing per decision. After this, every order carries one id from arrival to outcome, and everything below hangs off it.

| On the site | What it shows |
|---|---|
| One order, step by step | A timeline: personal details hidden, model asked, fixes priced, limit checked, apps called. Time for each |
| What the AI read and wrote | For each Nemotron call: the masked input, the answer, words used, cost, and which numbers were checked |
| Is everything running? | Each part, live: running, slow, or not connected. Errors and slowest steps over the last day |
| Full record | Every action in order, searchable, with who or what did it. Download as a file |
| Ask why | Nemotron 3.5 Super VL reads the timeline picture and the record, and explains it in two sentences. A number that is not in the record is blocked |

How it is built:

- **OpenTelemetry**, the open standard, in the API and the model worker. Each step writes to our database (what the site shows) and, when connected, to **Nebius Tracing**, which accepts it directly from an app and opens in Grafana.
- **Our own count of words, time and cost for each Nemotron call.** Token Factory's built-in charts cover dedicated endpoints only, and we use the public ones.
- **NVIDIA DCGM Exporter** for processor use, memory and temperature once the model runs on a Nebius GPU.
- One structured log line per event, with the same id. Masked values only: no names, emails or card numbers, no keys. Old records are trimmed.

Nebius and NVIDIA, all together:

| Piece | Job | State |
|---|---|---|
| NVIDIA KumoTabular | Checks every order | Works today, on CPU |
| Nemotron 3.5 Lightning | Picks the action, writes the to-do, second look before sending | Waiting for the key |
| Nemotron 3 Ultra or Super | Investigation report | Built, waiting for the key |
| Nemotron 3.5 Super VL | Reads photos, and explains the timeline | Photo reading built, waiting for the key |
| Nebius Tracing | Keeps the record of every step | New |
| Nebius hosting | Runs the site, the model worker and the database at a public address. A Serverless endpoint is one container, so the first step of C4 picks between endpoints plus a managed database and one GPU machine that runs everything | New |
| NVIDIA DCGM Exporter | GPU health | New, needs the GPU |

Looked at and left out: NeMo Guardrails and NeMo Agent Toolkit. Both are good, but our checks already do their job, and each would add a second way of calling the model beside the official SDK that rule 2 requires.

## 5. The charts

Each one gets a finding as its title, written from live data and tested against it.

| Screen | Chart | Plain question |
|---|---|---|
| Watch it work | 1. 100 squares | How sure is it? |
| | 2. Ranked bars | Which fix is worth most? |
| | 3. Money steps (waterfall) | Where does the $147 come from? |
| | 4. Before and after | Did the correction help? |
| Needs your OK | uses 1, 2 and 3 inside closed lines | |
| | 5. Unusualness strip | Has it seen anything like this? |
| Results | 6. Flow (Sankey) | Where did every order go? |
| | 7. Savings over time | Is it paying off? |
| | 8. Bars by problem | What keeps going wrong? |
| | 9. Dots, likely against costly | Which orders matter most? |
| | 10. Bars by fix | Which fixes earn the most? |
| | 11. Minute-by-minute strip | What did it do, and when? |
| Your rules | 12. Dots with a draggable limit | What would it do alone? |
| | 13. Bars by kind | How many examples does it have of each? |
| Does it work? | 14. Learning lines | How few examples does it need? |
| | 15. Caught and missed | What did each tool miss? |
| | 16. Honesty line | When it says 80, is it right 80 times? |
| | 17. Speed bars | How long does it take? |
| | 18. Cost bars | What does it cost to run? |
| Behind the scenes | 19. Step timeline | Where did the time go? |
| | 20. Speed over the day | Is it getting slower? |
| | 21. Errors by part | What fails, and how often? |
| | 22. AI use | How many words and how much money did the AI use? |

Removed: number-tile sparklines, risk map, class ribbon, value-at-risk area, cumulative net saved. The colour ramps stay for charts that need them.

Limits kept from the existing rules: savings are "expected", never "saved" as money received; no claim that the unusualness score catches the burst (O-16); no win claimed on speed or cost; "CPU" until a GPU runs.

## 6. Affected files

| Area | Files |
|---|---|
| Rules and design | `CLAUDE.md` (rule 5), `docs/03-DESIGN-SYSTEM-AND-FRONTEND.md`, `docs/02`, `docs/04`, `docs/05`, `docs/06`, `docs/FEATURE_MAP.md`, `.env.example` |
| API, new | `app/services/connectors.py` (the only file that imports `composio`), `app/services/news_watch.py` (the only file that imports `tavily`), `app/services/tracing.py` (the only file that imports `opentelemetry`), `app/services/outbox.py`, `app/routes/{runs,activity,insights,apps,record}.py` |
| API, changed | `app/main.py`, `app/config.py`, `app/models/entities.py`, `app/schemas/api.py`, `app/routes/{decisions,system}.py`, `app/services/{scoring,stream_manager,workspaces,arena_runner,seeder,nebius_llm,forensics_agent}.py`, `pyproject.toml` |
| Model worker | `services/gpu_worker/`: pass the id through, report step times |
| Web, new | `src/app/(site)/` (public pages), `src/app/app/` (app pages), `src/components/{site,story,home,inbox,results,rules,record,apps}/`, `src/components/charts/ChartBlock.tsx`, `src/lib/labels/` |
| Web, changed | `src/app/layout.tsx`, `src/components/{shell,charts,arena,connect,guide}/`, ESLint config, `next.config`, `package.json` |
| Web, removed | most of `src/components/command/`, `src/components/finops/` as a screen, the old `src/app/{arena,connect,finops}` pages (redirects stay) |
| Tests | `apps/web/e2e/`: most of the 27 tests open `/`, which becomes the public front page, so each screen task moves its own tests to the new address and wording. A7 changes the "page never scrolls" test to cover the app only. New API tests per task |

New packages: `react-resizable-panels`, `composio`, `tavily-python` (all MIT), `opentelemetry-sdk` and its OTLP exporter (licence to confirm when added).

## 7. Tasks

S is under half a day, M about a day, L two to three days, for one builder. Each task ends with the full test suite green and one commit. Sonnet subagents build; the main session reviews the diff, runs the tests and looks at the screen.

### Stage A: needs nothing from you except approval

| # | Task | Size | Needs | Done when |
|---|---|---|---|---|
| A1 | Rewrite `docs/03` and rule 5 around the new shell, chart block and word list | S | approval | You have read and agreed it |
| A2 | Label files for six industries | M | A1 | A test fails if any class, column or fix lacks a plain name |
| A3 | Count how many orders wait at each limit over all 200 rows per industry | S | none | Table in `docs/measurements`; limits chosen from it |
| A4 | API: activity log, outbox, stored priced fixes, action times, status counts, limit setting | L | A1 | Approving twice at once acts once; demo database rebuilt |
| A5 | Record every step: one id per order, spans to our database, structured logs, word and cost count per AI call | M | A4 | One order's steps add up to its total time; a test proves no personal detail or key is ever stored |
| A6 | Chart block with required explanations, full-size view and table view | M | A1 | A chart without an explanation fails type-check; each title function is property-tested against its data, including ties, zero and negatives |
| A7 | New shell: public site header and footer, app menu, resizable panels, phone layout, redirects | M | A1 | Panel resizes by mouse and keyboard and is remembered; no sideways scroll at 390 px |
| A8 | Needs your OK | M | A2, A4, A6, A7 | List, panel, approve and "this is wrong" pass end to end |
| A9 | Watch it work, with the 3D path | L | A2, A4, A6, A7 | One click runs a real order; it stops for approval; reload keeps its place |
| A10 | Front page and in-app Home | M | A7, A9 | A fresh reader says what it does from the first screen alone |
| A11 | Results, 6 charts | M | A4, A6, A7 | Every figure matches a direct database query |
| A12 | Your rules: limit chart, rule test on past orders, examples, score before and after | M | A4, A6, A7 | A rule can be tried and dropped with nothing kept |
| A13 | Does it work?: five charts, plus a plain "where it falls short" | M | A6, A7 | Figures match the stored benchmark runs |
| A14 | Behind the scenes: timeline, what is running, full record, 4 charts | L | A5, A6, A7 | Figures match the stored steps; search and download work |
| A15 | Other public pages: six industries, help, status, privacy, developers, changes, not found, error | M | A2, A7 | Every link works; each page passes the accessibility check |
| A16 | Add your own data, in plain words, private to the browser that added it | M | A2, A4, A7 | Existing upload tests pass with new words; a second browser cannot list, open or download it |
| A17 | Delete the old screens, shorten the tour to five steps | S | A8 to A16 | No unused component left; tour never opens by itself |

### Stage B: needs a Composio key and demo accounts

| # | Task | Size | Needs | Done when |
|---|---|---|---|---|
| B1 | One real call per app, response saved as a test fixture | S | key, accounts | We hold a real response for changing a sheet row and adding a to-do, with working links |
| B2 | Send from the outbox: allowed list, once only, caps, stop switch, retry | M | A4, B1 | Tests cover double click, timeout after sending, app down, cap reached |
| B3 | Connected apps screen; links to the order book and to-do on Watch it work and Needs your OK | S | B2, A8, A9 | Turning an app off shows "Not connected" everywhere |
| B4 | "Handle the next 20 alone", with grouped log lines | M | B2, A9 | 20 orders finish; every one is explained; no app call holds up the stream |

### Stage C: needs the Nebius key

| # | Task | Size | Needs | Done when |
|---|---|---|---|---|
| C1 | Live check of the investigation report and the third benchmark lane | S | key | Both run against Token Factory; saved as evals |
| C2 | Nemotron picks the action and writes the to-do | M | C1, B2 | It can only pick an allowed action; a made-up number is blocked; evals pass |
| C3 | Nemotron 3.5 Super VL reads evidence photos on the main path | M | C1, A9 | A photo changes a real decision, on screen |
| C4 | Host the site and the model on Nebius, GPU included, and measure | L | GPU credits | It answers with your Mac switched off; measured numbers replace the CPU ones |
| C5 | Send the record to Nebius Tracing | S | A5, Nebius project | The same order opens in our site and in Grafana |
| C6 | "Ask why": Nemotron explains a slow or failed run | M | A14, C1 | On ten seeded slow or failed runs it names the right step; invented numbers are blocked |

### Stage D: needs a Tavily key. First to cut

| # | Task | Size | Needs | Done when |
|---|---|---|---|---|
| D1 | News watcher: Search and Extract, quoted source, suggested rule, accept or refuse | M | key, A12 | No order data in any search; results cached; spend capped under 6,720 of 8,000 credits |

### Stage E: proof and submission

| # | Task | Size | Needs | Done when |
|---|---|---|---|---|
| E1 | Cold-reader test on every screen | S | A17 | Five of five fresh readers say what each screen is for and what each chart means |
| E2 | Watch the hosted site through judging, to 9 Apr 2027 | S | C4 | The status page shows it up; spending stays under a cap you set |
| E3 | Three-minute video and submission text | M | E1, E2 | Product on screen within 10 seconds, a started fix by 30 |

Optional, only if you say yes to question 5: sign-in to save your own data (M).

Order: A1 → A2, A3, A4, A6, A7 → A5, A8, A9, A10 → C1 the day the Nebius key arrives → B1 to B4 → A11 to A17 → C2 to C6 → D → E. If time runs short, cut from the back: D1, then the calendar and sheet-intake automations, then charts 9, 10, 13 and 21, then the developer and changes pages.

## 8. Dependencies

| What | From whom | Blocks |
|---|---|---|
| Approval of this plan and of changing rule 5 | you | everything |
| Nebius Token Factory key, GPU credits (due about 2026-12-22), and a Nebius project with an observability key | you | stage C. **Without real Nebius use the entry fails stage one of judging.** |
| Composio project key; throwaway GitHub account with one public repo; throwaway Google account | you | stage B |
| Tavily key | you | stage D |

You paste keys into `.env` yourself.

## 9. Risks

| Risk | What we do about it |
|---|---|
| Rebuilding the front end breaks what works | Screen by screen, `/arena`, `/connect` and `/finops` still work, suite green at every commit; old screens go only when the new ones pass |
| More charts bring the clutter back | At most two charts visible at once, checked by a test that counts words, numbers and controls per screen |
| A title claims something the data does not say | Titles are functions of the data with property tests |
| The public order book or to-do list gets abused by strangers on the link | Fixed templates, caps, throwaway accounts, one stop switch |
| The record leaks personal details | Masked before it is written, and a test that feeds in fake emails, phones and cards and searches the stored record for them |
| Recording every step slows things down | Sent in the background; speed measured before and after, no more than 5% slower |
| A Nebius GPU left running eats the credits | Spending cap, off outside judging hours unless you want it always on, CPU version as the fallback |
| More pages bring more half-finished corners | Six industry pages share one template; no page ships with placeholder text |
| Composio's default GitHub permission is broad | Throwaway account that owns nothing else; visitors are never asked to connect GitHub |
| A message is sent but the reply is lost | Outbox marks it "Not sure, checking" and looks before retrying |
| Composio or GitHub is down while a judge looks | The decision still completes; the screen says the message is waiting |
| The inbox floods: 40 to 121 of 200 rows can need a decision | Limits chosen from A3; list grouped by problem; at most five shown first |
| The $5,000 figures distract from the core | Stage A alone is a complete, better product |
| ngrok on a laptop dies during judging | C4 moves it to Nebius |

## 10. Proof bar

| Measure at 1440×900 | Today's first screen | Target, every screen | Mock-up, busiest screen |
|---|---|---|---|
| Words visible | 354 | 250 or fewer; front page 130 or fewer | 250 (Needs your OK) |
| Numbers visible | 162 | 40 or fewer | 24 (Needs your OK) |
| Clickable things | 301 | 20 or fewer | 19 |
| Charts with no explanation | nearly all | 0 | 0 |
| Technical names outside "For engineers" | on most rows | 0 | 0 |
| Steps with no record | nearly all | 0 | not built |

First check, done on 2026-12-21 with fresh AI readers who saw only screenshots and knew nothing about the product (one per design; real people come in task E1):

- **Today's screen:** the reader listed over 20 words they did not know, was guessing at or had no idea about four of the nine things they listed as charts, and rated it 2 of 5 for calm.
- **First mock-up:** purpose and charts understood. The money, the limit and what "Approve" does were not.
- **Current mock-up:** the money, the limit, what "Approve" does and the timeline were all explained back correctly. Screens rated 5, 5, 3 and 4 for calm; the 3 is Needs your OK.
- That reader also caught an order shown as both waiting and already sent, and two headlines that claimed too much. Those are fixed, and the fixes have not been re-tested.

Still unclear to them, and part of task A8: what "This is wrong" does, who is paid for a face check, and where "1 in 5" comes from. Unknown words left: "crypto vouchers", "outside apps", "order book".

Never traded away: every existing API behaviour and its tests, read-only checking of every number, the licence, direct Token Factory calls, no sign-in for judges, and no claim the measurements do not support.

## 11. Open questions

1. On the public link, may it act alone under the limit, or must every action wait for a click?
2. Which bonus prize matters most to you, since only one can be won?
3. Does "size adjustable" mean panels that drag wider and charts that open full size, or tiles you can move around freely?
4. Are you happy with the look: light by default, calm, one accent colour, the 3D path?
5. By "logging", did you mean sign-in, or records of what the site does? The plan has the records; sign-in is optional.
