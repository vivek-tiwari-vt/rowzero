# Product Requirements Document (PRD): RowZero 3.0
**Product Name:** RowZero — Operational Decision & Tabular Intelligence Platform  
**Competition Targets:** Nebius AI Builder Hackathon Grand Prize ($20,000) + Best Use of NVIDIA ($5,000)  
**Deadline:** March 11, 2027 @ 12:00 PM PST

---

## 1. Executive Summary & Core Problem
Modern organizations store their real-time operational state in structured database tables and event streams (orders, shipments, patient encounters, workspace telemetry, GPU job queues, manufacturing lots), while operational rules, emerging threat alerts, and policy exceptions live in unstructured natural language (Slack incident channels, policy memos, clinical discharge notes, customs bulletins).

When a zero-day operational shift happens—a brand-new fraud pattern at 9:00 AM, a sudden port inspection rule, or a defective raw-material batch—teams hit three structural walls:
1. **Cold-Start Failure in Classic Tabular ML:** Tree ensembles (`XGBoost`, `LightGBM`, `CatBoost`) excel when trained on thousands of historical labeled rows from a stationary distribution, but struggle when operators only have **3 to 16 confirmed examples** of a new pattern plus an exception written in English.
2. **Latency, Cost & Arithmetic Fragility in Text-Serialized LLMs:** Converting wide relational tables into CSV strings inside LLM prompts inflates token spend, adds multi-second latency per row, degrades numeric probability calibration, and risks miscounted aggregates on cohort queries.
3. **Passive Risk Scores Without Optimal Actions:** Knowing an order or shipment has `0.86` failure probability still leaves frontline operators guessing *which controllable column* (step-up auth, hub reroute, home nurse visit, Spot GPU migration) rescues the row at the highest net dollar Expected Value (`Delta-EV`).

## 2. Product Vision
RowZero turns any relational table or stream into an **active, self-adapting decision shield** in minutes:
- **Universal Schema & Controllability Profiler:** Ingests CSV/Parquet files and JSON webhooks; detects types, masks PII, and separates immutable context columns from controllable action levers. Connecting an external PostgreSQL URI is off in the public zero-login demo (`ALLOW_EXTERNAL_DB_URI=false`, ADR-011).
- **Native GPU Tabular-Language Foundation Layer (`Nebius AI Cloud`):** Runs `NVIDIA Kumo-Labs TLP` (up to 10-class tabular-language classification from few-shot anchor rows + plain-English descriptions) and `NVIDIA KumoTabular` (P10/P50/P90 numeric quantile forecasting) alongside an Out-of-Distribution (OOD) Drift Sentinel.
- **Constrained `Delta-EV` GPU Counterfactual Sweeper:** Evaluates up to 64 valid single- and two-lever perturbations in one batched GPU pass to select the highest-net-value rescue intervention.
- **Code-Verified Deep Forensics (`Nebius Token Factory`):** Calls `NVIDIA Nemotron` directly on Nebius Token Factory with a read-only DuckDB SQL & Python verification sandbox so every cited dollar sum, count, or percentage carries an auditable `query_hash`. The reasoning model is `nvidia/Nemotron-3.5-Super-VL` (ADR-007), which also does two vision jobs: `/connect` turns a dropped screenshot into a draft schema, sample anchors and policy, and Forensics inspects a flagged row's Visual Evidence image alongside the SQL. No figure is ever taken from an image.
- **1-Click In-Context Active Learning & 3-Way Live Benchmark Arena:** Operator overrides immediately join the active GPU reference buffer without retraining jobs, while `/arena` proves live accuracy, latency, and cost gains over Cold-Start XGBoost and CSV-in-Prompt LLM baselines.

---

## 3. User Personas
1. **Frontline Operations / Risk Lead ("The Operator"):** Needs to stop an active operational bleed in under 5 minutes using 4 real examples and a plain-English rule, review counterfactual ROI cards, and teach edge cases with 1 click.
2. **Platform / Backend Engineer ("The Integrator"):** Integrates RowZero via `POST /api/v1/workspaces/{id}/score` or webhooks; requires strict JSON schemas, sub-second GPU scoring, deterministic SQL provenance, and Spot-GPU failover safety.
3. **Hackathon Judge ("The Evaluator"):** Evaluates Technological Implementation, Quality of Idea, Potential Impact, and Presentation within 3 minutes; expects zero-login instant interactivity, live Nebius + NVIDIA telemetry, and honest empirical benchmarks.

---

## 4. Six Pre-Built Horizontal Industry Workspaces
All six templates run on the **exact same domain-agnostic inference, counterfactual, active-learning, and forensic codebase**—zero domain-specific `if template == ...` branches in core scoring logic.

The generated seed files (splits, zero-day markers, evidence images) follow the seed-data contract in `docs/02-TECHNICAL-SPEC.md` §5.1. Lever columns are ordinary feature columns: each row carries the lever setting that was in force.

### Template 1: `fintech_checkout` — Fintech & E-Commerce Checkout Shield
- **Value-at-Risk Column:** `cart_total_usd`
- **Columns:** `event_id` (id), `account_age_mins` (numeric), `cart_total_usd` (numeric), `sku_category` (categorical: `physical_goods`, `digital_gift_card`, `crypto_voucher`, `saas_seat_pack`), `account_tier` (categorical: `free`, `pro`, `enterprise`), `ip_billing_distance_km` (numeric), `cards_attempted_24h` (numeric), `device_velocity_1h` (numeric), `auth_challenge` (lever), `fulfillment_hold_mins` (lever), `customer_email` (PII-masked), `analyst_context_note` (free_text).
- **Default Plain-English Policy:** *"Flag digital_gift_card and crypto_voucher orders between $170 and $320 placed within 35 minutes of signup when ip_billing_distance_km exceeds 350 km or cards_attempted_24h >= 3, EXCEPT verified enterprise tier accounts purchasing employee bulk rewards."*
- **Outcome Classes (5):** `legitimate` (safe class), `gift_card_triangulation`, `credential_stuffing_ato`, `promo_abuse_ring`, `enterprise_bulk_valid` (safe class).
- **Controllable Levers:**
  - `auth_challenge`: `none` ($0.00, friction 0.00), `sms_otp` ($0.06, friction 0.01), `biometric_3ds` ($0.18, friction 0.035).
  - `fulfillment_hold_mins`: `0` ($0.00), `15` ($0.40 ops review share), `60` ($1.80 manual queue, constraint: `account_tier != 'enterprise'`).

### Template 2: `supply_chain_tariff` — Global Supply Chain & Cold-Chain Tariff Rescue
- **Value-at-Risk Column:** `cargo_value_usd`
- **Columns:** `shipment_id` (id), `hs_tariff_code` (categorical: `HS-3002-BIO`, `HS-8471-GPU`, `HS-0709-AGRI`, `HS-9018-MED`), `cargo_value_usd` (numeric), `cold_chain_margin_hrs` (numeric), `origin_port` (categorical), `entry_hub` (categorical: `EWR`, `RTM`, `ORD`, `YYZ`), `port_vessel_queue` (numeric), `carrier_tier` (categorical: `standard`, `priority_air`), `pre_clear_broker` (categorical: `false`, `true`), `expected_delay_hrs` (numeric, regression target), `customs_bulletin_note` (free_text). `entry_hub`, `carrier_tier` and `pre_clear_broker` are the levers.
- **Default Plain-English Policy:** *"Emergency customs agricultural & biologics inspection hold applies to HS-3002-BIO and HS-0709-AGRI entering EWR or RTM when port_vessel_queue > 12; protect surgical/biologics lots with cold_chain_margin_hrs < 18 from spoilage."*
- **Outcome Classes (4) + Quantile Target:** Classes: `on_time_clear` (safe), `customs_inspection_hold`, `cold_chain_spoilage_hazard`, `missed_intermodal_handoff`. Continuous regression column: `expected_delay_hrs` (`P10`, `P50`, `P90`).
- **Controllable Levers:**
  - `entry_hub`: `EWR` ($0), `RTM` ($0), `ORD` ($140 reroute), `YYZ` ($195 reroute).
  - `carrier_tier`: `standard` ($0), `priority_air` ($420, constraint: `cargo_value_usd >= 2500`).
  - `pre_clear_broker`: `false` ($0), `true` ($65).

### Template 3: `clinical_readmission` — Healthcare Care-Transition & 30-Day Readmission Triage
- **Value-at-Risk Column:** `preventable_readmission_cost_usd` (default $14,500 DRG penalty exposure)
- **Columns:** `encounter_id` (id), `primary_dx_group` (categorical: `heart_failure`, `post_op_ortho`, `copd_flare`, `aki_renal`), `los_days` (numeric), `egfr_delta_pct` (numeric), `bnp_discharge` (numeric), `active_med_count` (numeric), `med_added_count` (numeric), `lives_alone` (categorical: `false`, `true`), `pharmacy_distance_km` (numeric), `followup_protocol` (lever), `pharmacy_fulfillment` (lever), `patient_phone` (PII-masked), `discharge_nurse_note` (free_text).
- **Default Plain-English Policy:** *"Escalate heart_failure and aki_renal discharges when med_added_count >= 3 or bnp_discharge > 450, especially if discharge_nurse_note mentions diuretic confusion, language barrier, or lack of ride to pharmacy."*
- **Outcome Classes (4):** `stable_home_recovery` (safe), `med_nonadherence_relapse`, `fluid_overload_decompensation`, `missed_followup_transit_gap`.
- **Controllable Levers:**
  - `followup_protocol`: `standard_14d` ($0), `telehealth_48h` ($48), `visiting_rn_48h` ($195).
  - `pharmacy_fulfillment`: `retail_pickup` ($0), `bedside_meds_to_beds` ($32).

### Template 4: `saas_churn_guard` — B2B SaaS Revenue & Silent-Churn Interceptor
- **Value-at-Risk Column:** `quarterly_arr_at_risk_usd`
- **Columns:** `workspace_id` (id), `quarterly_arr_at_risk_usd` (numeric), `days_to_renewal` (numeric), `active_seat_ratio` (numeric), `seat_delta_30d_pct` (numeric), `api_5xx_rate_pct` (numeric), `exec_sponsor_login_gap_days` (numeric), `full_export_events_7d` (numeric), `engineering_intervention` (lever), `commercial_bridge` (lever), `csm_ticket_digest` (free_text).
- **Default Plain-English Policy:** *"Do not false-alarm on normal holiday seat dips; flag genuine churn when full_export_events_7d >= 2 combines with api_5xx_rate_pct > 1.2% or csm_ticket_digest mentions competitor evaluation within 75 days of renewal."*
- **Outcome Classes (4):** `healthy_or_seasonal_dip` (safe), `technical_reliability_churn`, `competitor_migration_flight`, `seat_contraction_downsize`.
- **Controllable Levers:**
  - `engineering_intervention`: `none` ($0), `dedicated_se_swarm` ($240 internal cost).
  - `commercial_bridge`: `none` ($0), `seat_flex_60d` ($150 EV concession), `annual_10pct_lock` (friction 0.08, constraint: `days_to_renewal <= 90`).

### Template 5: `nebius_gpu_finops` — Cloud & AI GPU Cluster FinOps Autopilot
- **Value-at-Risk Column:** `projected_waste_or_sla_penalty_usd`
- **Columns:** `job_id` (id), `workload_kind` (categorical: `lora_ablation`, `batch_eval_sweep`, `prod_realtime_inference`, `multinode_pretrain`), `gpu_sku` (categorical lever: `H100_80GB`, `L40S_48GB`, `RTX_PRO_6000`), `capacity_tier` (categorical lever: `on_demand`, `preemptible_spot`), `avg_sm_util_pct` (numeric), `vram_peak_gb` (numeric), `checkpoint_interval_mins` (numeric), `deadline_slack_hrs` (numeric), `spot_discount_pct` (numeric), `estimated_job_bill_usd` (numeric, regression target), `scheduler_sla_note` (free_text). `checkpoint_interval_mins` is also a lever.
- **Default Plain-English Policy:** *"Migrate lora_ablation and batch_eval_sweep workloads with checkpoint_interval_mins <= 20 and deadline_slack_hrs >= 3.0 onto Preemptible Spot instances; right-size H100_80GB jobs using < 36 GB VRAM onto L40S_48GB unless scheduler_sla_note flags customer-facing realtime SLA."*
- **Outcome Classes (4) + Quantile Target:** Classes: `optimal_gpu_placement` (safe), `spot_arbitrage_opportunity`, `vram_overprovisioned_waste`, `preemption_sla_violation_risk`. Continuous target: `estimated_job_bill_usd`.
- **Controllable Levers:**
  - `capacity_tier`: `on_demand` ($0 switch cost), `preemptible_spot` ($2 checkpoint sync overhead, constraint: `workload_kind != 'prod_realtime_inference' and deadline_slack_hrs >= 2.0`).
  - `gpu_sku`: `H100_80GB` ($0), `L40S_48GB` ($5 container warm cost, constraint: `vram_peak_gb <= 44`), `RTX_PRO_6000` ($5).
  - `checkpoint_interval_mins`: `0`, `10` ($1.50 S3 I/O), `20` ($0.80 S3 I/O).

### Template 6: `cnc_yield_guard` — Semiconductor & Precision CNC Yield Guard
- **Value-at-Risk Column:** `lot_value_usd`
- **Columns:** `lot_id` (id), `alloy_batch_code` (categorical: `AL-7075-A1`, `AL-7075-K9`, `TI-6AL4V-B4`), `spindle_vibration_rms` (numeric), `chamber_humidity_pct` (numeric), `tool_wear_cycles` (numeric), `coolant_temp_delta_c` (numeric), `feed_rate_delta_pct` (lever), `preventive_tool_swap` (lever), `lot_value_usd` (numeric), `shift_log_note` (free_text).
- **Default Plain-English Policy:** *"Alloy batch AL-7075-K9 exhibits micro-fracture chatter when tool_wear_cycles > 360 and spindle_vibration_rms > 2.4 or shift_log_note mentions high-frequency whine; reduce feed rate or swap tool before scrap."*
- **Outcome Classes (4):** `within_tolerance_spec` (safe), `micro_fracture_scrap_hazard`, `thermal_expansion_drift`, `accelerometer_noise_artifact` (safe).
- **Controllable Levers:**
  - `feed_rate_delta_pct`: `0` ($0), `-12` ($28 cycle-time cost), `-22` ($58 cycle-time cost).
  - `preventive_tool_swap`: `false` ($0), `true` ($115 tool + downtime).

---

## 5. Epics, User Stories & Given/When/Then Acceptance Criteria

### Epic 1: Schema-Agnostic Ingestion & PII-Safe Controllability Profiling
- **US-1.1:** As an Integrator, I can upload a CSV/Parquet file or post a JSON stream and receive an automatic column profile within 3 seconds. (Connecting a Postgres table by URI needs `ALLOW_EXTERNAL_DB_URI=true`; it is off in the public demo, ADR-011.)
  - **AC-1.1.1:** Given a CSV/Parquet dataset up to 100,000 rows, When `POST /api/v1/workspaces/{id}/ingest` runs, Then every column is classified (`id`, `numeric`, `categorical`, `timestamp`, `free_text`), null rates and cardinalities are computed, and candidate controllable columns vs. immutable features are suggested.
  - **AC-1.1.2:** Given columns containing email addresses, phone numbers, SSNs, or 16-digit card numbers, When profiled, Then `pii_masked: true` is automatically enabled and raw values are redacted/hashed before any external Nebius Token Factory prompt request.

### Epic 2: Few-Shot Anchor Tagging & Plain-English Policy Hot-Deploy
- **US-2.1:** As an Operator, I can activate or edit a plain-English policy alongside 2 to 32 anchor rows without offline gradient training.
  - **AC-2.1.1:** Given 2 to 32 anchor rows spanning 2 to 10 outcome classes plus a natural-language policy string, When `PUT /api/v1/workspaces/{id}/policy` is called, Then the serialized context bundle updates on the Nebius GPU worker and Nebius Object Storage checkpoint in under 2 seconds.
  - **AC-2.1.2:** Given an attempt to configure >10 classes for `Kumo-Labs TLP`, When validated, Then the API returns HTTP `422` with an auto-bucketing suggestion (`top-9 + other_review`).

### Epic 3: Native Nebius GPU Inference, Quantiles & OOD Drift Sentinel
- **US-3.1:** As an Engineer, I receive calibrated class probabilities, numeric quantile forecasts, and OOD drift flags per row with real hardware latency telemetry.
  - **AC-3.1.1:** Given a batch of 1 to 64 rows, When scored by `services/gpu_worker`, Then class probabilities sum to `1.0 ± 1e-4`, `p10 <= p50 <= p90` holds for quantile targets, and `gpu_inference_ms`, `engine_used`, and `ood_score` (`[0, 1]`) are returned.
  - **AC-3.1.2:** Given an out-of-distribution row exceeding `policy.ood_threshold`, When evaluated in `autonomous` mode, Then auto-execution is suppressed and status becomes `pending_approval` with an `OOD Drift Warning` badge.

### Epic 4: Constrained `Delta-EV` GPU Counterfactual Optimizer
- **US-4.1:** As an Operator, I see the top 3 valid interventions ranked by net Expected Value (`Delta-EV`) and can test custom lever combinations interactively.
  - **AC-4.1.1:** Given a risky row and configured controllable levers with costs and constraint expressions, When counterfactual optimization runs, Then invalid actions violating constraints are excluded, up to 64 valid perturbations are scored in a single batched pass, and top interventions with `net_expected_value_usd > 0` are returned.

### Epic 5: Direct Nebius Token Factory SQL-Verified Forensics
- **US-5.1:** As an Analyst, every numeric figure in a forensic investigation is backed by deterministic DuckDB SQL or Python execution.
  - **AC-5.1.1:** Given a forensic request `POST /api/v1/decisions/{id}/forensics`, When `forensics_agent.py` calls NVIDIA Nemotron directly on Nebius Token Factory, Then the model uses read-only DuckDB tool calls to compute cohort statistics and every returned metric object contains `{ label, value, sql_query, query_hash, rows_scanned, execution_ms }`.
  - **AC-5.1.2:** Given any LLM response containing an unverified metric without a matching session `query_hash`, When post-validated, Then the ungrounded claim is rejected and automatically re-grounded via tool execution before returning.

### Epic 6: 1-Click Active Learning & 3-Way Live Benchmark Arena
- **US-6.1:** As an Operator, clicking Confirm or Override on any decision immediately updates the active GPU anchor buffer and reports validation F1 lift.
  - **AC-6.1.1:** Given an override `POST /api/v1/decisions/{id}/feedback` with corrected label and optional 1-line rationale, When processed, Then the row is persisted to `anchor_rows`, pushed to the GPU context buffer, checkpointed to S3, and holdout slice Macro-F1 before vs. after is broadcast via SSE.
- **US-6.2:** As a Judge, I can run a live 3-Way Benchmark Arena comparing Cold-Start XGBoost, Naive CSV-in-Prompt LLM, and RowZero on identical scarce-label streams.
  - **AC-6.2.1:** Given a scarce-label split (e.g., 6 to 12 labeled anchor rows + policy memo + 100 test events with a mid-stream zero-day shift), When `/arena` executes, Then Macro-F1, ECE calibration, P95 latency (ms), compute cost ($/10k decisions), and net operational dollars saved stream live across all three lanes.
