#!/usr/bin/env python3
"""
Deterministic Dataset & Policy Bundle Generator for RowZero 3.0.
Generates seed anchor rows, plain-English operational policies, controllable lever specs,
and 200-row evaluation streams (including zero-day regime shifts) for all 6 industries.
Uses only the Python standard library so it runs anywhere with zero extra dependencies.
"""

from __future__ import annotations

import csv
import json
import random
from pathlib import Path
from typing import Any

OUT_DIR = Path(__file__).resolve().parent / "generated"


def build_fintech(rng: random.Random) -> dict[str, Any]:
    policy = (
        "Flag digital_gift_card and crypto_voucher checkouts between $170 and $320 placed within "
        "35 minutes of signup when ip_billing_distance_km > 350 or cards_attempted_24h >= 3, "
        "EXCEPT verified enterprise account_tier purchasing employee bulk rewards."
    )
    levers = [
        {
            "column": "auth_challenge",
            "options": [
                {"value": "none", "direct_cost_usd": 0.0, "friction_rate": 0.0},
                {"value": "sms_otp", "direct_cost_usd": 0.06, "friction_rate": 0.01},
                {"value": "biometric_3ds", "direct_cost_usd": 0.18, "friction_rate": 0.035},
            ],
            "constraint_expr": "True",
        },
        {
            "column": "fulfillment_hold_mins",
            "options": [
                {"value": 0, "direct_cost_usd": 0.0, "friction_rate": 0.0},
                {"value": 15, "direct_cost_usd": 0.40, "friction_rate": 0.01},
                {"value": 60, "direct_cost_usd": 1.80, "friction_rate": 0.04},
            ],
            "constraint_expr": "account_tier != 'enterprise'",
        },
    ]
    anchors = [
        {"event_id": "CHK-A01", "account_age_mins": 14, "cart_total_usd": 220.0, "sku_category": "digital_gift_card", "account_tier": "free", "ip_billing_distance_km": 890, "cards_attempted_24h": 4, "auth_challenge": "none", "fulfillment_hold_mins": 0, "customer_email": "buyer14@tempinbox.io", "analyst_context_note": "New signup rapid gift card velocity mismatch", "ground_truth_label": "gift_card_triangulation"},
        {"event_id": "CHK-A02", "account_age_mins": 22, "cart_total_usd": 195.0, "sku_category": "crypto_voucher", "account_tier": "free", "ip_billing_distance_km": 610, "cards_attempted_24h": 3, "auth_challenge": "none", "fulfillment_hold_mins": 0, "customer_email": "u882@maildrop.cc", "analyst_context_note": "Proxy exit node mismatched billing zip", "ground_truth_label": "gift_card_triangulation"},
        {"event_id": "CHK-A03", "account_age_mins": 19, "cart_total_usd": 250.0, "sku_category": "digital_gift_card", "account_tier": "enterprise", "ip_billing_distance_km": 740, "cards_attempted_24h": 1, "auth_challenge": "none", "fulfillment_hold_mins": 0, "customer_email": "people-ops@acme-corp.com", "analyst_context_note": "Verified enterprise HR onboarding gift cards for remote employee", "ground_truth_label": "enterprise_bulk_valid"},
        {"event_id": "CHK-A04", "account_age_mins": 14200, "cart_total_usd": 84.5, "sku_category": "physical_goods", "account_tier": "pro", "ip_billing_distance_km": 12, "cards_attempted_24h": 1, "auth_challenge": "none", "fulfillment_hold_mins": 0, "customer_email": "sarah.k@example.com", "analyst_context_note": "Repeat domestic customer normal checkout", "ground_truth_label": "legitimate"},
        {"event_id": "CHK-A05", "account_age_mins": 8500, "cart_total_usd": 640.0, "sku_category": "saas_seat_pack", "account_tier": "pro", "ip_billing_distance_km": 2400, "cards_attempted_24h": 7, "auth_challenge": "none", "fulfillment_hold_mins": 0, "customer_email": "admin@studio-west.io", "analyst_context_note": "Password reset followed by 7 rapid BIN retries from foreign ASN", "ground_truth_label": "credential_stuffing_ato"},
        {"event_id": "CHK-A06", "account_age_mins": 18, "cart_total_usd": 210.0, "sku_category": "digital_gift_card", "account_tier": "free", "ip_billing_distance_km": 720, "cards_attempted_24h": 3, "auth_challenge": "biometric_3ds", "fulfillment_hold_mins": 15, "customer_email": "verified.traveler@gmail.com", "analyst_context_note": "Passed 3DS biometric challenge + 15m hold check cleanly", "ground_truth_label": "legitimate"},
    ]
    stream = []
    for i in range(1, 201):
        mode = rng.choices(["normal", "triangulation", "enterprise_exception", "ato"], weights=[0.50, 0.24, 0.14, 0.12])[0]
        if mode == "triangulation":
            row = {"event_id": f"CHK-{1000+i}", "account_age_mins": rng.randint(4, 33), "cart_total_usd": round(rng.uniform(175, 310), 2), "sku_category": rng.choice(["digital_gift_card", "crypto_voucher"]), "account_tier": "free", "ip_billing_distance_km": rng.randint(410, 1800), "cards_attempted_24h": rng.randint(2, 5), "auth_challenge": "none", "fulfillment_hold_mins": 0, "customer_email": f"anon{i}@tempmail.org", "analyst_context_note": "Zero-day gift card velocity pattern after signup", "ground_truth_label": "gift_card_triangulation"}
        elif mode == "enterprise_exception":
            row = {"event_id": f"CHK-{1000+i}", "account_age_mins": rng.randint(10, 34), "cart_total_usd": round(rng.uniform(180, 300), 2), "sku_category": "digital_gift_card", "account_tier": "enterprise", "ip_billing_distance_km": rng.randint(450, 1600), "cards_attempted_24h": 1, "auth_challenge": "none", "fulfillment_hold_mins": 0, "customer_email": f"procurement{i}@fortune-client.com", "analyst_context_note": "Verified enterprise SSO workspace issuing employee spot bonus", "ground_truth_label": "enterprise_bulk_valid"}
        elif mode == "ato":
            row = {"event_id": f"CHK-{1000+i}", "account_age_mins": rng.randint(2000, 30000), "cart_total_usd": round(rng.uniform(350, 1200), 2), "sku_category": rng.choice(["crypto_voucher", "saas_seat_pack"]), "account_tier": "pro", "ip_billing_distance_km": rng.randint(1200, 5000), "cards_attempted_24h": rng.randint(5, 9), "auth_challenge": "none", "fulfillment_hold_mins": 0, "customer_email": f"member{i}@company.io", "analyst_context_note": "Credential stuffing burst after session cookie change", "ground_truth_label": "credential_stuffing_ato"}
        else:
            row = {"event_id": f"CHK-{1000+i}", "account_age_mins": rng.randint(300, 45000), "cart_total_usd": round(rng.uniform(25, 420), 2), "sku_category": rng.choice(["physical_goods", "saas_seat_pack"]), "account_tier": rng.choice(["free", "pro", "enterprise"]), "ip_billing_distance_km": rng.randint(2, 120), "cards_attempted_24h": 1, "auth_challenge": "none", "fulfillment_hold_mins": 0, "customer_email": f"customer{i}@example.org", "analyst_context_note": "Standard recurring device session", "ground_truth_label": "legitimate"}
        stream.append(row)
    return {
        "slug": "fintech_checkout",
        "name": "Fintech & E-Commerce Checkout Shield",
        "target_column": "ground_truth_label",
        "regression_column": None,
        "value_at_risk_column": "cart_total_usd",
        "safe_classes": ["legitimate", "enterprise_bulk_valid"],
        "classes": ["legitimate", "gift_card_triangulation", "credential_stuffing_ato", "enterprise_bulk_valid"],
        "natural_language_policy": policy,
        "controllable_levers": levers,
        "anchors": anchors,
        "stream": stream,
    }


def build_generic_template(
    rng: random.Random,
    slug: str,
    name: str,
    policy: str,
    value_col: str,
    safe_classes: list[str],
    classes: list[str],
    regression_col: str | None,
    levers: list[dict[str, Any]],
    anchors: list[dict[str, Any]],
    row_builder: Any,
) -> dict[str, Any]:
    return {
        "slug": slug,
        "name": name,
        "target_column": "ground_truth_label",
        "regression_column": regression_col,
        "value_at_risk_column": value_col,
        "safe_classes": safe_classes,
        "classes": classes,
        "natural_language_policy": policy,
        "controllable_levers": levers,
        "anchors": anchors,
        "stream": [row_builder(rng, idx) for idx in range(1, 161)],
    }


def generate_all() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    rng = random.Random(20270311)

    templates: list[dict[str, Any]] = [build_fintech(rng)]

    # 2. Global Supply Chain & Cold-Chain Tariff Rescue
    templates.append(
        build_generic_template(
            rng=rng,
            slug="supply_chain_tariff",
            name="Global Supply Chain & Cold-Chain Tariff Rescue",
            policy="Emergency customs biologics & agri hold applies to HS-3002-BIO and HS-0709-AGRI entering EWR or RTM when port_vessel_queue > 12; protect surgical/biologics cargo with cold_chain_margin_hrs < 18.",
            value_col="cargo_value_usd",
            safe_classes=["on_time_clear"],
            classes=["on_time_clear", "customs_inspection_hold", "cold_chain_spoilage_hazard"],
            regression_col="expected_delay_hrs",
            levers=[
                {"column": "entry_hub", "options": [{"value": "EWR", "direct_cost_usd": 0.0, "friction_rate": 0.0}, {"value": "ORD", "direct_cost_usd": 140.0, "friction_rate": 0.0}, {"value": "YYZ", "direct_cost_usd": 195.0, "friction_rate": 0.0}], "constraint_expr": "True"},
                {"column": "pre_clear_broker", "options": [{"value": "false", "direct_cost_usd": 0.0, "friction_rate": 0.0}, {"value": "true", "direct_cost_usd": 65.0, "friction_rate": 0.0}], "constraint_expr": "True"},
                {"column": "carrier_tier", "options": [{"value": "standard", "direct_cost_usd": 0.0, "friction_rate": 0.0}, {"value": "priority_air", "direct_cost_usd": 420.0, "friction_rate": 0.0}], "constraint_expr": "cargo_value_usd >= 2500"},
            ],
            anchors=[
                {"shipment_id": "SHP-A01", "hs_tariff_code": "HS-3002-BIO", "cargo_value_usd": 18400.0, "cold_chain_margin_hrs": 11.5, "entry_hub": "EWR", "port_vessel_queue": 19, "carrier_tier": "standard", "pre_clear_broker": "false", "customs_bulletin_note": "Biologics surgical lot hitting EWR agricultural inspection backlog", "expected_delay_hrs": 26.0, "ground_truth_label": "cold_chain_spoilage_hazard"},
                {"shipment_id": "SHP-A02", "hs_tariff_code": "HS-0709-AGRI", "cargo_value_usd": 6200.0, "cold_chain_margin_hrs": 38.0, "entry_hub": "RTM", "port_vessel_queue": 16, "carrier_tier": "standard", "pre_clear_broker": "false", "customs_bulletin_note": "Manual tariff document inspection at Rotterdam", "expected_delay_hrs": 19.5, "ground_truth_label": "customs_inspection_hold"},
                {"shipment_id": "SHP-A03", "hs_tariff_code": "HS-3002-BIO", "cargo_value_usd": 19200.0, "cold_chain_margin_hrs": 13.0, "entry_hub": "YYZ", "port_vessel_queue": 5, "carrier_tier": "priority_air", "pre_clear_broker": "true", "customs_bulletin_note": "Pre-cleared broker air route via YYZ bypassing EWR hold", "expected_delay_hrs": 1.5, "ground_truth_label": "on_time_clear"},
                {"shipment_id": "SHP-A04", "hs_tariff_code": "HS-8471-GPU", "cargo_value_usd": 42000.0, "cold_chain_margin_hrs": 999.0, "entry_hub": "ORD", "port_vessel_queue": 7, "carrier_tier": "standard", "pre_clear_broker": "true", "customs_bulletin_note": "Server electronics cleared automated lane", "expected_delay_hrs": 1.0, "ground_truth_label": "on_time_clear"},
            ],
            row_builder=lambda r, i: (
                {"shipment_id": f"SHP-{2000+i}", "hs_tariff_code": "HS-3002-BIO", "cargo_value_usd": round(r.uniform(9000, 28000), 2), "cold_chain_margin_hrs": round(r.uniform(8, 17), 1), "entry_hub": "EWR", "port_vessel_queue": r.randint(14, 24), "carrier_tier": "standard", "pre_clear_broker": "false", "customs_bulletin_note": "New 06:00 UTC biologics inspection hold active at EWR", "expected_delay_hrs": round(r.uniform(20, 34), 1), "ground_truth_label": "cold_chain_spoilage_hazard"}
                if i % 3 == 0
                else {"shipment_id": f"SHP-{2000+i}", "hs_tariff_code": r.choice(["HS-8471-GPU", "HS-9018-MED"]), "cargo_value_usd": round(r.uniform(3500, 32000), 2), "cold_chain_margin_hrs": round(r.uniform(36, 120), 1), "entry_hub": r.choice(["ORD", "YYZ"]), "port_vessel_queue": r.randint(3, 10), "carrier_tier": "standard", "pre_clear_broker": "true", "customs_bulletin_note": "Green customs corridor", "expected_delay_hrs": round(r.uniform(0.5, 3.5), 1), "ground_truth_label": "on_time_clear"}
            ),
        )
    )

    # 3. Healthcare Care-Transition Triage
    templates.append(
        build_generic_template(
            rng=rng,
            slug="clinical_readmission",
            name="Healthcare Care-Transition & 30-Day Readmission Triage",
            policy="Escalate heart_failure and aki_renal discharges when med_added_count >= 3 or bnp_discharge > 450, especially when discharge_nurse_note mentions diuretic dosing confusion or lack of pharmacy transit.",
            value_col="preventable_readmission_cost_usd",
            safe_classes=["stable_home_recovery"],
            classes=["stable_home_recovery", "fluid_overload_decompensation", "med_nonadherence_relapse"],
            regression_col=None,
            levers=[
                {"column": "followup_protocol", "options": [{"value": "standard_14d", "direct_cost_usd": 0.0, "friction_rate": 0.0}, {"value": "telehealth_48h", "direct_cost_usd": 48.0, "friction_rate": 0.0}, {"value": "visiting_rn_48h", "direct_cost_usd": 195.0, "friction_rate": 0.0}], "constraint_expr": "True"},
                {"column": "pharmacy_fulfillment", "options": [{"value": "retail_pickup", "direct_cost_usd": 0.0, "friction_rate": 0.0}, {"value": "bedside_meds_to_beds", "direct_cost_usd": 32.0, "friction_rate": 0.0}], "constraint_expr": "True"},
            ],
            anchors=[
                {"encounter_id": "ENC-A01", "primary_dx_group": "heart_failure", "bnp_discharge": 620, "med_added_count": 4, "pharmacy_distance_km": 19.5, "followup_protocol": "standard_14d", "pharmacy_fulfillment": "retail_pickup", "patient_phone": "312-555-0142", "preventable_readmission_cost_usd": 14800.0, "discharge_nurse_note": "Patient lives alone and expressed confusion on loop diuretic morning dose", "ground_truth_label": "fluid_overload_decompensation"},
                {"encounter_id": "ENC-A02", "primary_dx_group": "aki_renal", "bnp_discharge": 290, "med_added_count": 4, "pharmacy_distance_km": 26.0, "followup_protocol": "standard_14d", "pharmacy_fulfillment": "retail_pickup", "patient_phone": "312-555-0198", "preventable_readmission_cost_usd": 12400.0, "discharge_nurse_note": "No family car available to pick up new prescriptions until next week", "ground_truth_label": "med_nonadherence_relapse"},
                {"encounter_id": "ENC-A03", "primary_dx_group": "heart_failure", "bnp_discharge": 580, "med_added_count": 3, "pharmacy_distance_km": 18.0, "followup_protocol": "visiting_rn_48h", "pharmacy_fulfillment": "bedside_meds_to_beds", "patient_phone": "312-555-0111", "preventable_readmission_cost_usd": 14800.0, "discharge_nurse_note": "Meds delivered bedside + 48h visiting RN weight check scheduled", "ground_truth_label": "stable_home_recovery"},
                {"encounter_id": "ENC-A04", "primary_dx_group": "post_op_ortho", "bnp_discharge": 95, "med_added_count": 1, "pharmacy_distance_km": 3.2, "followup_protocol": "standard_14d", "pharmacy_fulfillment": "retail_pickup", "patient_phone": "312-555-0177", "preventable_readmission_cost_usd": 9200.0, "discharge_nurse_note": "Spouse present at teach-back; ambulating independently", "ground_truth_label": "stable_home_recovery"},
            ],
            row_builder=lambda r, i: (
                {"encounter_id": f"ENC-{3000+i}", "primary_dx_group": "heart_failure", "bnp_discharge": r.randint(470, 820), "med_added_count": r.randint(3, 5), "pharmacy_distance_km": round(r.uniform(12, 30), 1), "followup_protocol": "standard_14d", "pharmacy_fulfillment": "retail_pickup", "patient_phone": f"312-555-{1000+i:04d}", "preventable_readmission_cost_usd": 14500.0, "discharge_nurse_note": "Uncertain about diuretic titration and lacks pharmacy ride", "ground_truth_label": "fluid_overload_decompensation"}
                if i % 3 == 0
                else {"encounter_id": f"ENC-{3000+i}", "primary_dx_group": "post_op_ortho", "bnp_discharge": r.randint(70, 210), "med_added_count": 1, "pharmacy_distance_km": round(r.uniform(1.5, 7.0), 1), "followup_protocol": "standard_14d", "pharmacy_fulfillment": "retail_pickup", "patient_phone": f"312-555-{1000+i:04d}", "preventable_readmission_cost_usd": 9600.0, "discharge_nurse_note": "Clear discharge teach-back completed with family", "ground_truth_label": "stable_home_recovery"}
            ),
        )
    )

    # 4. B2B SaaS Silent-Churn Interceptor
    templates.append(
        build_generic_template(
            rng=rng,
            slug="saas_churn_guard",
            name="B2B SaaS Revenue & Silent-Churn Interceptor",
            policy="Ignore normal seasonal seat dips; flag churn when full_export_events_7d >= 2 coincides with api_5xx_rate_pct > 1.2 or csm_ticket_digest mentions competitor PoC migration within 75 days of renewal.",
            value_col="quarterly_arr_at_risk_usd",
            safe_classes=["healthy_or_seasonal_dip"],
            classes=["healthy_or_seasonal_dip", "technical_reliability_churn", "competitor_migration_flight"],
            regression_col=None,
            levers=[
                {"column": "engineering_intervention", "options": [{"value": "none", "direct_cost_usd": 0.0, "friction_rate": 0.0}, {"value": "dedicated_se_swarm", "direct_cost_usd": 240.0, "friction_rate": 0.0}], "constraint_expr": "True"},
                {"column": "commercial_bridge", "options": [{"value": "none", "direct_cost_usd": 0.0, "friction_rate": 0.0}, {"value": "seat_flex_60d", "direct_cost_usd": 150.0, "friction_rate": 0.02}], "constraint_expr": "days_to_renewal <= 90"},
            ],
            anchors=[
                {"workspace_id": "WS-A01", "quarterly_arr_at_risk_usd": 18000.0, "days_to_renewal": 42, "seat_delta_30d_pct": -18.0, "api_5xx_rate_pct": 2.6, "full_export_events_7d": 4, "engineering_intervention": "none", "commercial_bridge": "none", "csm_ticket_digest": "VP Eng frustrated by webhook 502 timeouts; exported workspace CSVs", "ground_truth_label": "technical_reliability_churn"},
                {"workspace_id": "WS-A02", "quarterly_arr_at_risk_usd": 24000.0, "days_to_renewal": 55, "seat_delta_30d_pct": -22.0, "api_5xx_rate_pct": 0.2, "full_export_events_7d": 3, "engineering_intervention": "none", "commercial_bridge": "none", "csm_ticket_digest": "Asked for bulk schema export while testing rival vendor sandbox", "ground_truth_label": "competitor_migration_flight"},
                {"workspace_id": "WS-A03", "quarterly_arr_at_risk_usd": 16500.0, "days_to_renewal": 190, "seat_delta_30d_pct": -15.0, "api_5xx_rate_pct": 0.1, "full_export_events_7d": 0, "engineering_intervention": "none", "commercial_bridge": "none", "csm_ticket_digest": "Normal December holiday PTO seat dip; champion happy", "ground_truth_label": "healthy_or_seasonal_dip"},
                {"workspace_id": "WS-A04", "quarterly_arr_at_risk_usd": 19000.0, "days_to_renewal": 38, "seat_delta_30d_pct": -16.0, "api_5xx_rate_pct": 2.1, "full_export_events_7d": 2, "engineering_intervention": "dedicated_se_swarm", "commercial_bridge": "seat_flex_60d", "csm_ticket_digest": "SE swarm patched SDK retry bug + 60d flex bridge signed", "ground_truth_label": "healthy_or_seasonal_dip"},
            ],
            row_builder=lambda r, i: (
                {"workspace_id": f"WS-{4000+i}", "quarterly_arr_at_risk_usd": round(r.uniform(8000, 35000), 2), "days_to_renewal": r.randint(18, 72), "seat_delta_30d_pct": round(r.uniform(-30, -12), 1), "api_5xx_rate_pct": round(r.uniform(1.4, 3.8), 2), "full_export_events_7d": r.randint(2, 6), "engineering_intervention": "none", "commercial_bridge": "none", "csm_ticket_digest": "Bulk CSV export triggered after repeated API 5xx timeout alert", "ground_truth_label": "technical_reliability_churn"}
                if i % 3 == 0
                else {"workspace_id": f"WS-{4000+i}", "quarterly_arr_at_risk_usd": round(r.uniform(6000, 28000), 2), "days_to_renewal": r.randint(95, 260), "seat_delta_30d_pct": round(r.uniform(-14, 8), 1), "api_5xx_rate_pct": round(r.uniform(0.02, 0.35), 2), "full_export_events_7d": 0, "engineering_intervention": "none", "commercial_bridge": "none", "csm_ticket_digest": "Normal holiday vacation login dip; healthy NPS", "ground_truth_label": "healthy_or_seasonal_dip"}
            ),
        )
    )

    # 5. Cloud & AI GPU Cluster FinOps Autopilot (Meta-Nebius Showcase)
    templates.append(
        build_generic_template(
            rng=rng,
            slug="nebius_gpu_finops",
            name="Cloud & AI GPU Cluster FinOps Autopilot",
            policy="Migrate lora_ablation and batch_eval_sweep jobs with checkpoint_interval_mins <= 20 and deadline_slack_hrs >= 3.0 onto preemptible_spot; right-size H100_80GB jobs using < 36 GB VRAM onto L40S_48GB unless scheduler_sla_note marks customer-facing realtime production.",
            value_col="projected_waste_or_sla_penalty_usd",
            safe_classes=["optimal_gpu_placement"],
            classes=["optimal_gpu_placement", "spot_arbitrage_opportunity", "vram_overprovisioned_waste", "preemption_sla_violation_risk"],
            regression_col="estimated_job_bill_usd",
            levers=[
                {"column": "capacity_tier", "options": [{"value": "on_demand", "direct_cost_usd": 0.0, "friction_rate": 0.0}, {"value": "preemptible_spot", "direct_cost_usd": 2.0, "friction_rate": 0.0}], "constraint_expr": "workload_kind != 'prod_realtime_inference' and deadline_slack_hrs >= 2.0"},
                {"column": "gpu_sku", "options": [{"value": "H100_80GB", "direct_cost_usd": 0.0, "friction_rate": 0.0}, {"value": "L40S_48GB", "direct_cost_usd": 4.5, "friction_rate": 0.0}], "constraint_expr": "vram_peak_gb <= 44.0"},
            ],
            anchors=[
                {"job_id": "GPU-A01", "workload_kind": "lora_ablation", "gpu_sku": "H100_80GB", "capacity_tier": "on_demand", "vram_peak_gb": 28.0, "checkpoint_interval_mins": 10, "deadline_slack_hrs": 8.0, "projected_waste_or_sla_penalty_usd": 185.0, "estimated_job_bill_usd": 290.0, "scheduler_sla_note": "7-run LoRA ablation sweep with S3 checkpoints enabled", "ground_truth_label": "spot_arbitrage_opportunity"},
                {"job_id": "GPU-A02", "workload_kind": "batch_eval_sweep", "gpu_sku": "H100_80GB", "capacity_tier": "on_demand", "vram_peak_gb": 22.0, "checkpoint_interval_mins": 15, "deadline_slack_hrs": 5.5, "projected_waste_or_sla_penalty_usd": 140.0, "estimated_job_bill_usd": 210.0, "scheduler_sla_note": "Offline benchmark sweep underutilizing 80GB H100 VRAM", "ground_truth_label": "vram_overprovisioned_waste"},
                {"job_id": "GPU-A03", "workload_kind": "lora_ablation", "gpu_sku": "L40S_48GB", "capacity_tier": "preemptible_spot", "vram_peak_gb": 29.0, "checkpoint_interval_mins": 10, "deadline_slack_hrs": 7.5, "projected_waste_or_sla_penalty_usd": 185.0, "estimated_job_bill_usd": 68.0, "scheduler_sla_note": "Right-sized L40S Spot PVM with 10m S3 checkpointing", "ground_truth_label": "optimal_gpu_placement"},
                {"job_id": "GPU-A04", "workload_kind": "prod_realtime_inference", "gpu_sku": "H100_80GB", "capacity_tier": "on_demand", "vram_peak_gb": 68.0, "checkpoint_interval_mins": 0, "deadline_slack_hrs": 0.0, "projected_waste_or_sla_penalty_usd": 950.0, "estimated_job_bill_usd": 410.0, "scheduler_sla_note": "Customer-facing realtime production endpoint strict zero-preemption SLA", "ground_truth_label": "optimal_gpu_placement"},
            ],
            row_builder=lambda r, i: (
                {"job_id": f"GPU-{5000+i}", "workload_kind": r.choice(["lora_ablation", "batch_eval_sweep"]), "gpu_sku": "H100_80GB", "capacity_tier": "on_demand", "vram_peak_gb": round(r.uniform(18, 34), 1), "checkpoint_interval_mins": 10, "deadline_slack_hrs": round(r.uniform(4.0, 14.0), 1), "projected_waste_or_sla_penalty_usd": round(r.uniform(110, 340), 2), "estimated_job_bill_usd": round(r.uniform(180, 460), 2), "scheduler_sla_note": "Interruptible training sweep running on full-price On-Demand H100", "ground_truth_label": "spot_arbitrage_opportunity"}
                if i % 2 == 0
                else {"job_id": f"GPU-{5000+i}", "workload_kind": "prod_realtime_inference", "gpu_sku": "H100_80GB", "capacity_tier": "on_demand", "vram_peak_gb": round(r.uniform(58, 76), 1), "checkpoint_interval_mins": 0, "deadline_slack_hrs": 0.0, "projected_waste_or_sla_penalty_usd": 900.0, "estimated_job_bill_usd": 380.0, "scheduler_sla_note": "Customer-facing production SLA locked on reserved/on-demand H100", "ground_truth_label": "optimal_gpu_placement"}
            ),
        )
    )

    # 6. Semiconductor & Precision CNC Yield Guard
    templates.append(
        build_generic_template(
            rng=rng,
            slug="cnc_yield_guard",
            name="Semiconductor & Precision CNC Yield Guard",
            policy="Alloy batch AL-7075-K9 develops micro-fracture chatter when tool_wear_cycles > 360 and spindle_vibration_rms > 2.4 or shift_log_note reports high-frequency harmonic whine; slow feed rate or swap tool before scrap.",
            value_col="lot_value_usd",
            safe_classes=["within_tolerance_spec"],
            classes=["within_tolerance_spec", "micro_fracture_scrap_hazard", "thermal_expansion_drift"],
            regression_col=None,
            levers=[
                {"column": "feed_rate_delta_pct", "options": [{"value": 0, "direct_cost_usd": 0.0, "friction_rate": 0.0}, {"value": -12, "direct_cost_usd": 28.0, "friction_rate": 0.0}, {"value": -22, "direct_cost_usd": 58.0, "friction_rate": 0.0}], "constraint_expr": "True"},
                {"column": "preventive_tool_swap", "options": [{"value": "false", "direct_cost_usd": 0.0, "friction_rate": 0.0}, {"value": "true", "direct_cost_usd": 115.0, "friction_rate": 0.0}], "constraint_expr": "True"},
            ],
            anchors=[
                {"lot_id": "LOT-A01", "alloy_batch_code": "AL-7075-K9", "spindle_vibration_rms": 2.95, "tool_wear_cycles": 410, "feed_rate_delta_pct": 0, "preventive_tool_swap": "false", "lot_value_usd": 4800.0, "shift_log_note": "High-frequency harmonic whine heard on K9 alloy roughing pass", "ground_truth_label": "micro_fracture_scrap_hazard"},
                {"lot_id": "LOT-A02", "alloy_batch_code": "AL-7075-K9", "spindle_vibration_rms": 2.65, "tool_wear_cycles": 395, "feed_rate_delta_pct": -12, "preventive_tool_swap": "true", "lot_value_usd": 4800.0, "shift_log_note": "Fresh insert + 12% feed reduction stabilized surface finish", "ground_truth_label": "within_tolerance_spec"},
                {"lot_id": "LOT-A03", "alloy_batch_code": "AL-7075-A1", "spindle_vibration_rms": 1.15, "tool_wear_cycles": 210, "feed_rate_delta_pct": 0, "preventive_tool_swap": "false", "lot_value_usd": 3900.0, "shift_log_note": "Nominal spindle load and coolant delta", "ground_truth_label": "within_tolerance_spec"},
            ],
            row_builder=lambda r, i: (
                {"lot_id": f"LOT-{6000+i}", "alloy_batch_code": "AL-7075-K9", "spindle_vibration_rms": round(r.uniform(2.45, 3.4), 2), "tool_wear_cycles": r.randint(365, 470), "feed_rate_delta_pct": 0, "preventive_tool_swap": "false", "lot_value_usd": round(r.uniform(3200, 7400), 2), "shift_log_note": "Harmonic spindle chatter spike on AL-7075-K9 lot", "ground_truth_label": "micro_fracture_scrap_hazard"}
                if i % 3 == 0
                else {"lot_id": f"LOT-{6000+i}", "alloy_batch_code": "AL-7075-A1", "spindle_vibration_rms": round(r.uniform(0.8, 1.7), 2), "tool_wear_cycles": r.randint(80, 290), "feed_rate_delta_pct": 0, "preventive_tool_swap": "false", "lot_value_usd": round(r.uniform(2800, 6100), 2), "shift_log_note": "Optical metrology nominal", "ground_truth_label": "within_tolerance_spec"}
            ),
        )
    )

    manifest = []
    for tpl in templates:
        slug = tpl["slug"]
        json_path = OUT_DIR / f"{slug}.json"
        csv_path = OUT_DIR / f"{slug}_stream.csv"
        json_path.write_text(json.dumps(tpl, indent=2), encoding="utf-8")

        rows = tpl["stream"]
        with csv_path.open("w", newline="", encoding="utf-8") as fh:
            writer = csv.DictWriter(fh, fieldnames=list(rows[0].keys()))
            writer.writeheader()
            writer.writerows(rows)

        manifest.append({"slug": slug, "name": tpl["name"], "anchors": len(tpl["anchors"]), "stream_rows": len(rows)})
        print(f"[GENERATED] {slug}: {len(tpl['anchors'])} anchors, {len(rows)} stream rows -> {json_path.name}")

    (OUT_DIR / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"=== Successfully generated {len(templates)} horizontal industry workspaces in {OUT_DIR} ===")


if __name__ == "__main__":
    generate_all()
