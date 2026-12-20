# Design System & Frontend Specification: RowZero 3.0

## 1. Design Philosophy
RowZero's interface is an **Operational Command & Decision Cockpit** modeled after high-trust engineering systems (**Linear**, **Stripe Radar**, **Datadog Live Tail**):
- **Information-Dense, Zero Clutter:** No marketing hero banners on `/`. Judges land directly inside the live working cockpit with a 1-line dismissible context ribbon at the very top. `/` opens on `fintech_checkout`, dark theme, auto-streaming at 900 ms.
- **Strict `tabular-nums` Discipline:** Every numeric cell, probability bar, millisecond latency badge, and dollar `Delta-EV` figure uses `JetBrains Mono` with `font-variant-numeric: tabular-nums` so numbers stay vertically aligned during real-time streaming.
- **Hardware & Provenance Transparency:** Visually distinguish **NVIDIA GPU Tensor Scores**, **Counterfactual `Delta-EV` Math**, and **Nebius Token Factory DuckDB-Verified SQL Pills**.

---

## 2. Color, Typography & Surface Tokens (`apps/web/src/app/globals.css`)

```css
:root {
  --bg-canvas: #090B10;
  --bg-panel: #10141D;
  --bg-elevated: #171C28;
  --bg-subtle: #1E2536;

  --border-subtle: #1F2738;
  --border-strong: #2E3A52;

  --text-primary: #F3F5F9;
  --text-secondary: #9AA5B8;
  --text-muted: #647087;

  --accent-nebius: #38BDF8;   /* Sky Cyan — Nebius Cloud & Token Factory */
  --accent-nvidia: #76B900;   /* NVIDIA Green — Kumo-Labs TLP / CUDA GPU */
  --accent-primary: #6366F1;  /* Indigo — Interactive primary controls */

  --status-safe: #10B981;
  --status-safe-bg: rgba(16, 185, 129, 0.12);
  --status-warn: #F59E0B;
  --status-warn-bg: rgba(245, 158, 11, 0.14);
  --status-critical: #F43F5E;
  --status-critical-bg: rgba(244, 63, 94, 0.14);
}

.light {
  --bg-canvas: #F8FAFC;
  --bg-panel: #FFFFFF;
  --bg-elevated: #F1F5F9;
  --bg-subtle: #E2E8F0;
  --border-subtle: #E2E8F0;
  --border-strong: #CBD5E1;
  --text-primary: #0F172A;
  --text-secondary: #475569;
  --text-muted: #64748B;
}
```

---

## 3. Navigation & 4-Screen Information Architecture

### Global Top Bar (`h-12`, sticky, always visible)
- **Left:** `RowZero` geometric mark + **Workspace Industry Switcher** (`Select` dropdown listing all 6 seeded workspaces with icon + active anchor count + `+ Connect Custom Data`).
- **Center Navigation Tabs:**
  1. `Command Center` (`/`)
  2. `3-Way Benchmark Arena` (`/arena`)
  3. `Connect Data` (`/connect`)
  4. `Nebius & GPU FinOps` (`/finops`)
- **Right Live Hardware Telemetry Strip:**
  - Pill 1, the engine badge: `<engine> • <device_name> • <latency> ms`. Three states, taken from `engine_used` and never anything else: `kumo-tlp+kumo-tabular-large-cuda` (`--accent-nvidia` dot, "NVIDIA GPU"), `kumo-tabular-small-cpu` (`--status-warn` dot, "CPU failover — degraded"), `cpu-dev-fallback` (`--text-muted` dot, "Dev fallback").
  - Pill 2 (`--accent-nebius` dot): `Token Factory: <fast_model_short> / <reasoning_model_short>`
  - Theme toggle (`Dark` / `Light`) & `?` Keyboard Shortcuts modal button.

---

## 4. Screen-by-Screen Functional & Component Breakdown

### Screen 1: `Command Center` (`/`) — 4-Zone Split Cockpit
1. **Action Sub-Toolbar (`h-11`):**
   - Stream controls: `[ ▶ Play Stream ]`, `[ ⏸ Pause ]`, **`[ ⚡ Inject Zero-Day Shift Burst ]`** (amber accent button—essential for 1-click judge testing!), `[ ↺ Reset ]`.
   - Mode selector: `Shadow` | `Copilot` | `Autonomous (Auto-Approve <= $25)`.
   - Live KPI counters (right-aligned): `Rows Scored`, `Threats / Failures Caught`, `Active Anchors (N)`, **`Net Value Saved ($)`**.

2. **Left Rail (`w-80`, collapsible): `Policy & Anchor Studio`**
   - **Plain-English Operational Policy Box:** Editable textarea pre-filled with the active workspace's policy rule, showing detected `@column` highlights and a **`[ Hot-Deploy Policy to GPU ]`** button with real elapsed millisecond toast (`Updated GPU context & S3 checkpoint in 142 ms`).
   - **Active GPU Reference Anchors (`N` cards):** Scrollable compact list showing each anchor row's ID, assigned class badge, and source pill (`Seed` vs `⚡ Live Operator Override`). Toggle individual anchors on/off to see live impact.
   - **Controllable Action Levers Panel:** Lists each lever column, allowed options, and editable unit dollar cost inputs.

3. **Center Stage (`flex-1`, min-w-0): `Virtualized Live Decision Grid`**
   - Built with `@tanstack/react-table` + `@tanstack/react-virtual` (smooth at 5,000+ rows).
   - Columns:
     1. `Time / ID` (monospace)
     2. `Key Context Signals` (2–3 domain highlight pills + truncated free-text note tooltip)
     3. `Prediction & Confidence` (semantic class pill + horizontal probability progress bar)
     4. `Quantile (P50 / P90)` (rendered when workspace has numeric regression target)
     5. `OOD` (green dot `<0.55`, amber `0.55–0.78`, pulsing rose badge `>=0.78`)
     6. `Top Rescue Action & Net ΔEV` (e.g., `pre_clear_broker=true • +$4,120`)
     7. `State` (`Auto-Executed`, `Needs Review`, `Approved`, `Overridden`, `Nominal`)

4. **Right Inspector Drawer (`w-[420px]`): `Decision, Counterfactual & Forensics Inspector`**
   - Updates immediately on row click or `J`/`K` keyboard navigation.
   - **Sub-Tab A: `Rescue Optimizer (ΔEV)`**
     - Full raw payload key-value viewer (with masked PII badge indicator on protected fields) + full free-text operational note callout.
     - **Class Probability Distribution Bar Chart** (all classes summing to 100%).
     - **Top 3 GPU Counterfactual Cards:** Each card shows:
       - Exact column mutations (`entry_hub: EWR -> YYZ`)
       - Animated `Before Risk -> After Risk` bar
       - Breakdown: `At-Risk: $14,200` | `Action Cost: $195` | **`Net ΔEV: +$9,845`**
       - Primary CTA: **`[ ✓ Approve & Execute Rescue (Enter) ]`**
     - **Interactive "What-If" Lever Sandbox:** Dropdowns for every controllable column; changing any dropdown calls `POST /what-if` and updates predicted risk + `Delta-EV` live (target `< 100 ms`; the UI shows the measured latency).
     - **Unobserved-class warning:** when the score response lists `unobserved_classes`, show an amber note naming the classes that have no enabled anchor.
     - **Active-Learning Teach Box:** **`[ ✎ Override Label & Teach GPU (O) ]`** expands inline class selector + 1-line rationale input -> submits to `/feedback` -> flashes live holdout F1 lift banner (`Holdout Macro-F1: 0.76 -> 0.89 (+0.13) with +1 anchor`).
   - **Sub-Tab B: `SQL-Verified Forensics (Nemotron)`**
     - CTA: **`[ 🔍 Run Token Factory Cohort Forensics (F) ]`**.
     - Displays step-by-step tool trace (`Executing read-only DuckDB query #1...`, `Synthesizing root cause with Nemotron...`).
     - Renders executive headline, root-cause narrative, and **Verified Metric Cards**. Every metric card has a **`[ ⧉ Verified SQL • #a94f1c ]`** pill; clicking it expands the exact read-only `SELECT ...` statement, rows scanned, execution time (`3.1 ms`), and mini result table.
     - **Visual Evidence panel:** when the row has an evidence image (thermal logger strip, customs manifest, alert or receipt card, vibration spectrogram), show its thumbnail with a caption and a `Sent to Nemotron-3.5-Super-VL` marker once Forensics runs. Images are rendered from PII-masked values. The narrative may describe the image; every figure still carries a SQL pill.

---

### Screen 2: `3-Way Benchmark Arena` (`/arena`)
- Header controls: Select Industry Workspace, choose Scarce-Label Anchor Budget (`4`, `8`, `16`, or `32` labeled rows), toggle `Include Zero-Day Policy Exception Shift`, click **`[ ▶ Run Live 3-Way Benchmark ]`**.
- **3 Synchronized Live Columns:**
  1. `Cold-Start XGBoost` (trained only on the $N$ anchor numeric/categorical features; blind to plain-English exception memo)
  2. `Naive CSV-in-Prompt LLM` (serializes anchor table + test row as CSV text into prompt)
  3. `RowZero Hybrid GPU` (`Kumo-Labs TLP` / `KumoTabular` + policy context + `Delta-EV` counterfactuals)
- **4 Live Recharts Visualizations:**
  - Chart 1: Rolling Macro-F1 across test stream (highlighting the vertical dashed line where the Zero-Day Shift begins!)
  - Chart 2: Cumulative Net Operational Dollars Recovered ($)
  - Chart 3: P95 Inference Latency per Row (ms)
  - Chart 4: Compute Cost per 10,000 Decisions ($)

---

### Screen 3: `Connect Custom Data Wizard` (`/connect`)
- **Step 1:** Drag-and-drop a CSV/Parquet file, load the sample CSV, or drop an image (screenshot or photo of a table, dashboard or policy memo). Three pre-loaded sample images are one click away. An image is sent to `Nemotron-3.5-Super-VL`, which returns a draft schema, sample anchors and policy for review in Steps 2–3. Before upload the UI states: "Uploaded images are sent to the model unredacted." A Postgres connection string is offered only when `ALLOW_EXTERNAL_DB_URI=true`; the public demo hides it.
- **Step 2:** Review Auto-Profiled Schema table — toggle PII masks, pick Target Outcome Column + Value-at-Risk Column, and check 1 to 4 Controllable Action Columns with unit dollar costs.
- **Step 3:** Tag 3+ Anchor Rows directly in an inline table + type Plain-English Operational Policy -> click **`[ Launch Live Workspace ]`** -> redirects to `/` streaming the user's custom dataset live!

---

### Screen 4: `Nebius & NVIDIA Infra FinOps` (`/finops`)
- Live hardware metrics card (`GPU Device`, `Engine Mode`, `Batch Throughput rows/sec`, `VRAM Allocated`, `Direct Token Factory Model IDs`, `Total Session Compute Spend ($)`).
- **Nebius Spot vs. On-Demand Economics Calculator:** Shows measured compute cost per 10,000 decisions on Nebius Preemptible Spot GPU vs. On-Demand vs. closed-API CSV prompting.
- **Interactive Spot Preemption & Checkpoint Drill:** Button **`[ ⚡ Simulate Nebius Spot VM Preemption (SIGTERM) ]`** flushes active anchor buffer to S3 (RustFS locally), reloads worker context from checkpoint, displays exact millisecond recovery timeline, and proves zero lost anchors or stream decisions.

---

## 5. Keyboard Shortcuts & UX Polish Checklist
- `Space`: Start / Pause stream
- `B`: Inject Zero-Day Anomaly Burst
- `J` / `K`: Next / Previous row in stream grid
- `Enter`: Approve recommended `Delta-EV` action for selected row
- `O`: Toggle Active-Learning Override form
- `F`: Run Code-Verified Nemotron Forensics
- `?`: Open Keyboard Shortcut cheat-sheet modal
