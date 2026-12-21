"""Data specs for the six seed workspaces (schemas, classes, levers and policies follow docs/01-PRD.md §4).

Sampler forms used in `base`, `by_class` and `zero_day.by_class`:
  ("u", lo, hi[, digits])  uniform float      ("i", lo, hi)  integer
  ("c", values[, weights]) choice             callable(rng, row_so_far)      anything else: constant
`base` describes an ordinary safe row; `by_class` overrides columns for a latent class; the zero-day
regime overrides them again. `defuse[lever][value][class]` is the chance that setting the lever turns a
row of that risk class into the first safe class.
"""

from __future__ import annotations

import random
from typing import Any

Row = dict[str, Any]


def opt(value: Any, cost: float = 0.0, friction: float = 0.0, constraint: str = "True") -> dict[str, Any]:
    return {"value": value, "direct_cost_usd": cost, "friction_rate": friction, "constraint_expr": constraint}


def email(rng: random.Random) -> str:
    return f"{rng.choice(['buyer', 'ops', 'team', 'acct', 'hello'])}{rng.randint(100, 9999)}@example.{rng.choice(['com', 'org', 'net'])}"


def phone(rng: random.Random) -> str:
    return f"312-555-01{rng.randint(0, 99):02d}"


FINTECH = {
    "slug": "fintech_checkout",
    "name": "Fintech & E-Commerce Checkout Shield",
    "id_column": "event_id",
    "id_prefix": "CHK",
    "value_at_risk_column": "cart_total_usd",
    "regression_column": None,
    "free_text_column": "analyst_context_note",
    "policy": (
        "Flag digital_gift_card and crypto_voucher orders between $170 and $320 placed within 35 minutes of "
        "signup when ip_billing_distance_km exceeds 350 km or cards_attempted_24h >= 3, EXCEPT verified "
        "enterprise tier accounts purchasing employee bulk rewards."
    ),
    "classes": {
        "legitimate": "Ordinary checkout by a real customer; no loss expected.",
        "gift_card_triangulation": "Stolen card used to buy resellable gift cards or vouchers soon after signup.",
        "credential_stuffing_ato": "Existing account taken over; many cards tried from a far-away network.",
        "promo_abuse_ring": "Throwaway accounts on one device farming sign-up promotions with small carts.",
        "enterprise_bulk_valid": "Verified enterprise account buying employee rewards in bulk; looks risky but is valid.",
    },
    "safe_classes": ["legitimate", "enterprise_bulk_valid"],
    "columns": {
        "event_id": "Checkout event identifier.",
        "account_age_mins": "Minutes since the account was created.",
        "cart_total_usd": "Order total in US dollars; the value at risk.",
        "sku_category": "Product category of the main cart item.",
        "account_tier": "Customer plan: free, pro or enterprise.",
        "ip_billing_distance_km": "Distance between the IP location and the billing address.",
        "cards_attempted_24h": "Distinct payment cards tried by this account in 24 hours.",
        "device_velocity_1h": "Checkouts from the same device in the last hour.",
        "auth_challenge": "Extra authentication applied at checkout.",
        "fulfillment_hold_mins": "Minutes the order is held before fulfilment.",
        "customer_email": "Customer email address (PII).",
        "analyst_context_note": "Free-text note from the risk analyst or alerting system.",
    },
    "levers": [
        {
            "column": "auth_challenge",
            "options": [opt("none"), opt("sms_otp", 0.06, 0.01), opt("biometric_3ds", 0.18, 0.035)],
        },
        {
            "column": "fulfillment_hold_mins",
            "options": [opt(0), opt(15, 0.40, 0.01), opt(60, 1.80, 0.04, "account_tier != 'enterprise'")],
        },
    ],
    "defuse": {
        "auth_challenge": {
            "sms_otp": {
                "gift_card_triangulation": 0.45,
                "credential_stuffing_ato": 0.55,
                "promo_abuse_ring": 0.10,
            },
            "biometric_3ds": {
                "gift_card_triangulation": 0.85,
                "credential_stuffing_ato": 0.90,
                "promo_abuse_ring": 0.20,
            },
        },
        "fulfillment_hold_mins": {
            15: {"gift_card_triangulation": 0.40, "promo_abuse_ring": 0.30, "credential_stuffing_ato": 0.20},
            60: {"gift_card_triangulation": 0.80, "promo_abuse_ring": 0.60, "credential_stuffing_ato": 0.50},
        },
    },
    "mix": {
        "baseline": {
            "legitimate": 0.70,
            "gift_card_triangulation": 0.05,
            "credential_stuffing_ato": 0.10,
            "promo_abuse_ring": 0.10,
            "enterprise_bulk_valid": 0.05,
        },
        "zero_day": {
            "legitimate": 0.40,
            "gift_card_triangulation": 0.30,
            "credential_stuffing_ato": 0.08,
            "promo_abuse_ring": 0.07,
            "enterprise_bulk_valid": 0.15,
        },
    },
    "base": {
        "account_age_mins": ("i", 300, 45000),
        "cart_total_usd": ("u", 20, 420, 2),
        "sku_category": (
            "c",
            ["physical_goods", "saas_seat_pack", "digital_gift_card", "crypto_voucher"],
            [0.55, 0.25, 0.15, 0.05],
        ),
        "account_tier": ("c", ["free", "pro", "enterprise"], [0.5, 0.35, 0.15]),
        "ip_billing_distance_km": ("i", 2, 420),
        "cards_attempted_24h": ("c", [1, 2, 3], [0.8, 0.15, 0.05]),
        "device_velocity_1h": ("i", 1, 4),
    },
    "by_class": {
        "gift_card_triangulation": {
            "account_age_mins": ("i", 30, 900),
            "cart_total_usd": ("u", 350, 900, 2),
            "sku_category": ("c", ["digital_gift_card", "crypto_voucher"], [0.7, 0.3]),
            "account_tier": ("c", ["free", "pro"], [0.8, 0.2]),
            "ip_billing_distance_km": ("i", 250, 2200),
            "cards_attempted_24h": ("i", 2, 5),
            "device_velocity_1h": ("i", 3, 9),
        },
        "credential_stuffing_ato": {
            "account_age_mins": ("i", 2000, 40000),
            "cart_total_usd": ("u", 300, 1300, 2),
            "sku_category": (
                "c",
                ["crypto_voucher", "saas_seat_pack", "digital_gift_card"],
                [0.45, 0.35, 0.2],
            ),
            "account_tier": ("c", ["pro", "free", "enterprise"], [0.6, 0.3, 0.1]),
            "ip_billing_distance_km": ("i", 900, 6000),
            "cards_attempted_24h": ("i", 4, 9),
            "device_velocity_1h": ("i", 6, 20),
        },
        "promo_abuse_ring": {
            "account_age_mins": ("i", 5, 300),
            "cart_total_usd": ("u", 15, 90, 2),
            "sku_category": ("c", ["physical_goods", "saas_seat_pack"], [0.7, 0.3]),
            "account_tier": "free",
            "ip_billing_distance_km": ("i", 5, 300),
            "cards_attempted_24h": ("i", 1, 3),
            "device_velocity_1h": ("i", 8, 30),
        },
        "enterprise_bulk_valid": {
            "account_age_mins": ("i", 8, 2000),
            "cart_total_usd": ("u", 170, 340, 2),
            "sku_category": ("c", ["digital_gift_card", "crypto_voucher"], [0.9, 0.1]),
            "account_tier": "enterprise",
            "ip_billing_distance_km": ("i", 150, 1800),
            "cards_attempted_24h": ("c", [1, 2], [0.85, 0.15]),
            "device_velocity_1h": ("i", 1, 5),
        },
    },
    "zero_day": {
        "description": "A new triangulation ring buys $170-$320 gift cards and vouchers within minutes of signup.",
        "by_class": {
            "gift_card_triangulation": {
                "account_age_mins": ("i", 3, 40),
                "cart_total_usd": ("u", 165, 330, 2),
                "ip_billing_distance_km": ("i", 200, 1900),
            }
        },
        "notes": {
            "gift_card_triangulation": [
                "Fresh signup went straight to gift cards; billing zip far from IP",
                "Third card tried in ten minutes on a brand-new account",
                "Voucher order minutes after registration through a proxy exit node",
                "New account, mid-value gift card, shipping email differs from billing",
            ]
        },
    },
    "notes": {
        "legitimate": [
            "Repeat customer on a known device",
            "Address and card match prior orders",
            "Returning buyer, saved payment method",
            "Customer travelling; confirmed by support chat last week",
        ],
        "gift_card_triangulation": [
            "Large gift card order from a recently created account",
            "Card declined twice, then a different card approved",
            "Billing country differs from IP country; resellable goods",
            "Delivery email on a disposable domain",
        ],
        "credential_stuffing_ato": [
            "Password reset followed by rapid card retries from a foreign ASN",
            "Session cookie changed mid-checkout; many BINs attempted",
            "Login from a new country minutes after a failed-login burst",
            "Saved card removed and several new cards added in one session",
        ],
        "promo_abuse_ring": [
            "Same device fingerprint across many new accounts using the signup coupon",
            "Small cart, first-order promo applied, device seen on 14 accounts today",
            "Sequential email aliases redeeming the welcome discount",
            "Burst of first-order checkouts from one device",
        ],
        "enterprise_bulk_valid": [
            "Verified enterprise SSO workspace issuing employee spot bonuses",
            "People-ops bulk reward order, purchase order on file",
            "Enterprise admin buying onboarding gift cards for remote hires",
            "Known corporate buyer; ships codes to staff in several regions",
        ],
    },
    "generic_notes": [
        "No analyst note",
        "Auto-routed by rules engine",
        "Queued for standard review",
        "Velocity check triggered",
        "Geo mismatch flag",
        "Manual review not requested",
    ],
    "pii": {"customer_email": email},
    "regression": None,
    "evidence": ("card", "Checkout risk alert", lambda row: row),
}


def _delay(rng: random.Random, row: Row, outcome: str) -> float:
    lo, hi = {
        "on_time_clear": (0.5, 4.0),
        "customs_inspection_hold": (12.0, 30.0),
        "cold_chain_spoilage_hazard": (16.0, 36.0),
        "missed_intermodal_handoff": (6.0, 20.0),
    }[outcome]
    hours = rng.uniform(lo, hi) + 0.25 * row["port_vessel_queue"]
    return round(hours * (0.6 if row["carrier_tier"] == "priority_air" else 1.0), 1)


SUPPLY = {
    "slug": "supply_chain_tariff",
    "name": "Global Supply Chain & Cold-Chain Tariff Rescue",
    "id_column": "shipment_id",
    "id_prefix": "SHP",
    "value_at_risk_column": "cargo_value_usd",
    "regression_column": "expected_delay_hrs",
    "free_text_column": "customs_bulletin_note",
    "policy": (
        "Emergency customs agricultural & biologics inspection hold applies to HS-3002-BIO and HS-0709-AGRI "
        "entering EWR or RTM when port_vessel_queue > 12; protect surgical/biologics lots with "
        "cold_chain_margin_hrs < 18 from spoilage."
    ),
    "classes": {
        "on_time_clear": "Shipment clears customs and reaches the consignee on schedule.",
        "customs_inspection_hold": "Shipment is pulled for manual customs inspection and delayed.",
        "cold_chain_spoilage_hazard": "Temperature-controlled cargo will exceed its cold-chain margin before release.",
        "missed_intermodal_handoff": "Shipment misses its onward truck or rail slot after arrival.",
    },
    "safe_classes": ["on_time_clear"],
    "columns": {
        "shipment_id": "Shipment identifier.",
        "hs_tariff_code": "Harmonised tariff code of the cargo.",
        "cargo_value_usd": "Declared cargo value in US dollars; the value at risk.",
        "cold_chain_margin_hrs": "Hours of temperature-safe time left on arrival.",
        "origin_port": "Port of loading.",
        "entry_hub": "Port or airport of entry.",
        "port_vessel_queue": "Vessels or flights waiting at the entry hub.",
        "carrier_tier": "Carrier service level.",
        "pre_clear_broker": "Whether a customs broker pre-cleared the shipment.",
        "customs_bulletin_note": "Free-text customs or carrier bulletin.",
        "expected_delay_hrs": "Delay against schedule in hours (regression target).",
    },
    "levers": [
        {"column": "entry_hub", "options": [opt("EWR"), opt("RTM"), opt("ORD", 140.0), opt("YYZ", 195.0)]},
        {
            "column": "carrier_tier",
            "options": [opt("standard"), opt("priority_air", 420.0, 0.0, "cargo_value_usd >= 2500")],
        },
        {"column": "pre_clear_broker", "options": [opt("false"), opt("true", 65.0)]},
    ],
    "defuse": {
        "entry_hub": {
            "ORD": {
                "customs_inspection_hold": 0.70,
                "cold_chain_spoilage_hazard": 0.65,
                "missed_intermodal_handoff": 0.20,
            },
            "YYZ": {
                "customs_inspection_hold": 0.75,
                "cold_chain_spoilage_hazard": 0.70,
                "missed_intermodal_handoff": 0.20,
            },
        },
        "carrier_tier": {
            "priority_air": {
                "cold_chain_spoilage_hazard": 0.80,
                "missed_intermodal_handoff": 0.75,
                "customs_inspection_hold": 0.15,
            }
        },
        "pre_clear_broker": {"true": {"customs_inspection_hold": 0.70, "cold_chain_spoilage_hazard": 0.35}},
    },
    "mix": {
        "baseline": {
            "on_time_clear": 0.68,
            "customs_inspection_hold": 0.12,
            "cold_chain_spoilage_hazard": 0.06,
            "missed_intermodal_handoff": 0.14,
        },
        "zero_day": {
            "on_time_clear": 0.40,
            "customs_inspection_hold": 0.25,
            "cold_chain_spoilage_hazard": 0.25,
            "missed_intermodal_handoff": 0.10,
        },
    },
    "base": {
        "hs_tariff_code": (
            "c",
            ["HS-8471-GPU", "HS-9018-MED", "HS-3002-BIO", "HS-0709-AGRI"],
            [0.35, 0.3, 0.2, 0.15],
        ),
        "cargo_value_usd": ("u", 2000, 45000, 2),
        "cold_chain_margin_hrs": ("u", 30, 140, 1),
        "origin_port": ("c", ["SGSIN", "NLRTM", "CNSHA", "BRSSZ", "INNSA"]),
        "entry_hub": ("c", ["ORD", "YYZ", "EWR", "RTM"], [0.35, 0.3, 0.2, 0.15]),
        "port_vessel_queue": ("i", 2, 13),
        "carrier_tier": ("c", ["standard", "priority_air"], [0.75, 0.25]),
        "pre_clear_broker": ("c", ["true", "false"], [0.6, 0.4]),
    },
    "by_class": {
        "customs_inspection_hold": {
            "hs_tariff_code": (
                "c",
                ["HS-0709-AGRI", "HS-3002-BIO", "HS-9018-MED", "HS-8471-GPU"],
                [0.45, 0.3, 0.15, 0.1],
            ),
            "cold_chain_margin_hrs": ("u", 24, 110, 1),
            "entry_hub": ("c", ["EWR", "RTM", "ORD", "YYZ"], [0.45, 0.4, 0.1, 0.05]),
            "port_vessel_queue": ("i", 9, 24),
            "carrier_tier": ("c", ["standard", "priority_air"], [0.9, 0.1]),
            "pre_clear_broker": ("c", ["false", "true"], [0.85, 0.15]),
        },
        "cold_chain_spoilage_hazard": {
            "hs_tariff_code": ("c", ["HS-3002-BIO", "HS-0709-AGRI", "HS-9018-MED"], [0.7, 0.2, 0.1]),
            "cargo_value_usd": ("u", 8000, 32000, 2),
            "cold_chain_margin_hrs": ("u", 6, 22, 1),
            "entry_hub": ("c", ["EWR", "RTM", "ORD"], [0.55, 0.4, 0.05]),
            "port_vessel_queue": ("i", 11, 26),
            "carrier_tier": ("c", ["standard", "priority_air"], [0.92, 0.08]),
            "pre_clear_broker": ("c", ["false", "true"], [0.85, 0.15]),
        },
        "missed_intermodal_handoff": {
            "cold_chain_margin_hrs": ("u", 20, 90, 1),
            "entry_hub": ("c", ["ORD", "YYZ", "EWR", "RTM"], [0.3, 0.2, 0.3, 0.2]),
            "port_vessel_queue": ("i", 10, 22),
            "carrier_tier": "standard",
            "pre_clear_broker": ("c", ["true", "false"], [0.5, 0.5]),
        },
    },
    "zero_day": {
        "description": "A 06:00 UTC emergency inspection hold on biologics and agricultural cargo starts at EWR and RTM.",
        "by_class": {
            "customs_inspection_hold": {
                "hs_tariff_code": ("c", ["HS-0709-AGRI", "HS-3002-BIO"], [0.6, 0.4]),
                "entry_hub": ("c", ["EWR", "RTM"], [0.6, 0.4]),
                "port_vessel_queue": ("i", 13, 26),
            },
            "cold_chain_spoilage_hazard": {
                "hs_tariff_code": ("c", ["HS-3002-BIO", "HS-0709-AGRI"], [0.8, 0.2]),
                "entry_hub": ("c", ["EWR", "RTM"], [0.65, 0.35]),
                "port_vessel_queue": ("i", 13, 27),
            },
        },
        "notes": {
            "customs_inspection_hold": [
                "New 06:00 UTC inspection order covers this tariff heading",
                "Manifest selected under the emergency agricultural hold",
                "Broker reports documents re-queued after the morning bulletin",
            ],
            "cold_chain_spoilage_hazard": [
                "Biologics lot stuck behind the new inspection queue; reefer on backup power",
                "Surgical lot margin shrinking while the hold backlog grows",
                "Temperature logger warning; release not expected before tonight",
            ],
        },
    },
    "notes": {
        "on_time_clear": [
            "Green customs corridor",
            "Cleared automated lane",
            "Pre-cleared; released on arrival",
            "Documents accepted at first submission",
        ],
        "customs_inspection_hold": [
            "Manual tariff document inspection requested",
            "Random physical exam selected at the terminal",
            "Certificate of origin queried by customs",
            "Phytosanitary paperwork under review",
        ],
        "cold_chain_spoilage_hazard": [
            "Reefer plug shortage reported at the terminal",
            "Cold-chain margin tight after a vessel delay",
            "Temperature excursion alert from the logger",
            "Dry ice replenishment not confirmed",
        ],
        "missed_intermodal_handoff": [
            "Rail slot missed; next departure tomorrow",
            "Truck appointment lapsed during gate congestion",
            "Chassis shortage at the hub",
            "Drayage carrier rescheduled twice",
        ],
    },
    "generic_notes": [
        "No bulletin",
        "Routine arrival notice",
        "Carrier ETA updated",
        "Awaiting terminal status",
        "Standard processing",
        "Port congestion advisory in effect",
    ],
    "pii": {},
    "regression": _delay,
    "evidence": (
        "series",
        "Cold-chain logger temperature",
        lambda row: ("°C", 4.0, max(0.5, (30 - row["cold_chain_margin_hrs"]) / 3), 8.0),
    ),
}


CLINICAL = {
    "slug": "clinical_readmission",
    "name": "Healthcare Care-Transition & 30-Day Readmission Triage",
    "id_column": "encounter_id",
    "id_prefix": "ENC",
    "value_at_risk_column": "preventable_readmission_cost_usd",
    "regression_column": None,
    "free_text_column": "discharge_nurse_note",
    "policy": (
        "Escalate heart_failure and aki_renal discharges when med_added_count >= 3 or bnp_discharge > 450, "
        "especially if discharge_nurse_note mentions diuretic confusion, language barrier, or lack of ride to pharmacy."
    ),
    "classes": {
        "stable_home_recovery": "Patient recovers at home without an unplanned return within 30 days.",
        "med_nonadherence_relapse": "Patient returns because new medication was not obtained or not taken as prescribed.",
        "fluid_overload_decompensation": "Patient returns with fluid overload, typically after a heart-failure or renal discharge.",
        "missed_followup_transit_gap": "Patient misses follow-up care because of transport or distance and deteriorates.",
    },
    "safe_classes": ["stable_home_recovery"],
    "columns": {
        "encounter_id": "Hospital encounter identifier.",
        "primary_dx_group": "Primary diagnosis group at discharge.",
        "los_days": "Length of stay in days.",
        "egfr_delta_pct": "Percent change in kidney function (eGFR) during the stay.",
        "bnp_discharge": "BNP level at discharge (pg/mL); higher means more cardiac strain.",
        "active_med_count": "Medications the patient is taking at discharge.",
        "med_added_count": "New medications started during the stay.",
        "lives_alone": "Whether the patient lives alone.",
        "pharmacy_distance_km": "Distance from home to the nearest pharmacy.",
        "followup_protocol": "Follow-up plan after discharge.",
        "pharmacy_fulfillment": "How discharge prescriptions are filled.",
        "preventable_readmission_cost_usd": "Estimated cost of a preventable readmission; the value at risk.",
        "patient_phone": "Patient phone number (PII).",
        "discharge_nurse_note": "Free-text note from the discharge nurse.",
    },
    "levers": [
        {
            "column": "followup_protocol",
            "options": [opt("standard_14d"), opt("telehealth_48h", 48.0), opt("visiting_rn_48h", 195.0)],
        },
        {
            "column": "pharmacy_fulfillment",
            "options": [opt("retail_pickup"), opt("bedside_meds_to_beds", 32.0)],
        },
    ],
    "defuse": {
        "followup_protocol": {
            "telehealth_48h": {
                "fluid_overload_decompensation": 0.45,
                "med_nonadherence_relapse": 0.35,
                "missed_followup_transit_gap": 0.70,
            },
            "visiting_rn_48h": {
                "fluid_overload_decompensation": 0.80,
                "med_nonadherence_relapse": 0.60,
                "missed_followup_transit_gap": 0.85,
            },
        },
        "pharmacy_fulfillment": {
            "bedside_meds_to_beds": {"med_nonadherence_relapse": 0.75, "fluid_overload_decompensation": 0.25}
        },
    },
    "mix": {
        "baseline": {
            "stable_home_recovery": 0.70,
            "med_nonadherence_relapse": 0.10,
            "fluid_overload_decompensation": 0.08,
            "missed_followup_transit_gap": 0.12,
        },
        "zero_day": {
            "stable_home_recovery": 0.42,
            "med_nonadherence_relapse": 0.22,
            "fluid_overload_decompensation": 0.26,
            "missed_followup_transit_gap": 0.10,
        },
    },
    "base": {
        "primary_dx_group": (
            "c",
            ["post_op_ortho", "heart_failure", "copd_flare", "aki_renal"],
            [0.4, 0.25, 0.2, 0.15],
        ),
        "los_days": ("i", 1, 6),
        "egfr_delta_pct": ("u", -8, 6, 1),
        "bnp_discharge": ("i", 60, 420),
        "active_med_count": ("i", 2, 9),
        "med_added_count": ("c", [0, 1, 2, 3], [0.3, 0.4, 0.2, 0.1]),
        "lives_alone": ("c", ["false", "true"], [0.75, 0.25]),
        "pharmacy_distance_km": ("u", 0.5, 12, 1),
        "preventable_readmission_cost_usd": ("u", 9000, 17000, 0),
    },
    "by_class": {
        "med_nonadherence_relapse": {
            "primary_dx_group": ("c", ["aki_renal", "heart_failure", "copd_flare"], [0.4, 0.35, 0.25]),
            "los_days": ("i", 3, 9),
            "egfr_delta_pct": ("u", -22, -2, 1),
            "bnp_discharge": ("i", 150, 560),
            "active_med_count": ("i", 7, 15),
            "med_added_count": ("i", 2, 5),
            "lives_alone": ("c", ["false", "true"], [0.45, 0.55]),
            "pharmacy_distance_km": ("u", 6, 32, 1),
        },
        "fluid_overload_decompensation": {
            "primary_dx_group": ("c", ["heart_failure", "aki_renal"], [0.8, 0.2]),
            "los_days": ("i", 4, 11),
            "egfr_delta_pct": ("u", -18, 0, 1),
            "bnp_discharge": ("i", 380, 900),
            "active_med_count": ("i", 6, 14),
            "med_added_count": ("i", 2, 5),
            "lives_alone": ("c", ["false", "true"], [0.5, 0.5]),
            "pharmacy_distance_km": ("u", 2, 25, 1),
        },
        "missed_followup_transit_gap": {
            "primary_dx_group": (
                "c",
                ["copd_flare", "post_op_ortho", "heart_failure", "aki_renal"],
                [0.35, 0.25, 0.25, 0.15],
            ),
            "los_days": ("i", 2, 7),
            "bnp_discharge": ("i", 80, 480),
            "lives_alone": ("c", ["false", "true"], [0.35, 0.65]),
            "pharmacy_distance_km": ("u", 14, 45, 1),
        },
    },
    "zero_day": {
        "description": "A new diuretic titration protocol sends heart-failure and renal patients home on three or more new medications.",
        "by_class": {
            "fluid_overload_decompensation": {
                "bnp_discharge": ("i", 450, 950),
                "med_added_count": ("i", 3, 6),
            },
            "med_nonadherence_relapse": {
                "med_added_count": ("i", 3, 6),
                "pharmacy_distance_km": ("u", 10, 36, 1),
            },
        },
        "notes": {
            "fluid_overload_decompensation": [
                "Unsure which diuretic dose to take in the morning under the new titration sheet",
                "Could not repeat back the weight-gain call threshold",
                "Daughter translating; patient did not follow the dosing change",
            ],
            "med_nonadherence_relapse": [
                "No ride to the pharmacy until next week; three new prescriptions",
                "Says the new tablets are too many to keep track of",
                "Interpreter unavailable at teach-back; new regimen not confirmed",
            ],
        },
    },
    "notes": {
        "stable_home_recovery": [
            "Teach-back completed with family present",
            "Ambulating independently; spouse at home",
            "Medications reviewed and understood",
            "Follow-up appointment booked before leaving",
        ],
        "med_nonadherence_relapse": [
            "Asked whether old tablets can be used instead of the new ones",
            "Cost concern raised about a new prescription",
            "Pill organiser declined",
            "Previous admission involved missed doses",
        ],
        "fluid_overload_decompensation": [
            "Mild ankle swelling at discharge",
            "Home scale not available for daily weights",
            "Salt restriction discussed; patient eats mostly canned food",
            "Short of breath on the stairs yesterday",
        ],
        "missed_followup_transit_gap": [
            "No car; relies on a neighbour for appointments",
            "Clinic is two bus changes away",
            "Missed the last two outpatient visits",
            "Phone number on file may be out of date",
        ],
    },
    "generic_notes": [
        "Routine discharge",
        "No concerns documented",
        "Discharge paperwork given",
        "Patient eager to go home",
        "Vitals stable at discharge",
        "Family to collect patient this afternoon",
    ],
    "pii": {"patient_phone": phone},
    "regression": None,
    "evidence": (
        "series",
        "Weight change since discharge",
        lambda row: ("kg", 0.0, row["bnp_discharge"] / 300, 2.0),
    ),
}


SAAS = {
    "slug": "saas_churn_guard",
    "name": "B2B SaaS Revenue & Silent-Churn Interceptor",
    "id_column": "workspace_id",
    "id_prefix": "WSP",
    "value_at_risk_column": "quarterly_arr_at_risk_usd",
    "regression_column": None,
    "free_text_column": "csm_ticket_digest",
    "policy": (
        "Do not false-alarm on normal holiday seat dips; flag genuine churn when full_export_events_7d >= 2 "
        "combines with api_5xx_rate_pct > 1.2% or csm_ticket_digest mentions competitor evaluation within "
        "75 days of renewal."
    ),
    "classes": {
        "healthy_or_seasonal_dip": "Account is healthy or showing an ordinary seasonal dip; renewal expected.",
        "technical_reliability_churn": "Customer is leaving because of API errors or reliability problems.",
        "competitor_migration_flight": "Customer is exporting data and evaluating a competing product.",
        "seat_contraction_downsize": "Customer will renew but with far fewer seats.",
    },
    "safe_classes": ["healthy_or_seasonal_dip"],
    "columns": {
        "workspace_id": "Customer workspace identifier.",
        "quarterly_arr_at_risk_usd": "Recurring revenue at stake this quarter; the value at risk.",
        "days_to_renewal": "Days until the contract renews.",
        "active_seat_ratio": "Share of paid seats active in the last 30 days.",
        "seat_delta_30d_pct": "Percent change in active seats over 30 days.",
        "api_5xx_rate_pct": "Percent of the customer's API calls returning server errors.",
        "exec_sponsor_login_gap_days": "Days since the executive sponsor last logged in.",
        "full_export_events_7d": "Full data exports in the last 7 days.",
        "engineering_intervention": "Engineering help assigned to the account.",
        "commercial_bridge": "Commercial concession offered to the account.",
        "csm_ticket_digest": "Free-text digest of recent support and success tickets.",
    },
    "levers": [
        {"column": "engineering_intervention", "options": [opt("none"), opt("dedicated_se_swarm", 240.0)]},
        {
            "column": "commercial_bridge",
            "options": [
                opt("none"),
                opt("seat_flex_60d", 150.0, 0.02),
                opt("annual_10pct_lock", 0.0, 0.08, "days_to_renewal <= 90"),
            ],
        },
    ],
    "defuse": {
        "engineering_intervention": {
            "dedicated_se_swarm": {"technical_reliability_churn": 0.80, "competitor_migration_flight": 0.15}
        },
        "commercial_bridge": {
            "seat_flex_60d": {
                "seat_contraction_downsize": 0.70,
                "competitor_migration_flight": 0.25,
                "technical_reliability_churn": 0.10,
            },
            "annual_10pct_lock": {"seat_contraction_downsize": 0.55, "competitor_migration_flight": 0.40},
        },
    },
    "mix": {
        "baseline": {
            "healthy_or_seasonal_dip": 0.70,
            "technical_reliability_churn": 0.08,
            "competitor_migration_flight": 0.08,
            "seat_contraction_downsize": 0.14,
        },
        "zero_day": {
            "healthy_or_seasonal_dip": 0.42,
            "technical_reliability_churn": 0.30,
            "competitor_migration_flight": 0.16,
            "seat_contraction_downsize": 0.12,
        },
    },
    "base": {
        "quarterly_arr_at_risk_usd": ("u", 5000, 40000, 2),
        "days_to_renewal": ("i", 20, 330),
        "active_seat_ratio": ("u", 0.55, 0.98, 2),
        "seat_delta_30d_pct": ("u", -18, 10, 1),
        "api_5xx_rate_pct": ("u", 0.01, 0.9, 2),
        "exec_sponsor_login_gap_days": ("i", 0, 25),
        "full_export_events_7d": ("c", [0, 1, 2], [0.8, 0.15, 0.05]),
    },
    "by_class": {
        "technical_reliability_churn": {
            "days_to_renewal": ("i", 10, 120),
            "active_seat_ratio": ("u", 0.4, 0.85, 2),
            "seat_delta_30d_pct": ("u", -28, -4, 1),
            "api_5xx_rate_pct": ("u", 0.9, 4.2, 2),
            "exec_sponsor_login_gap_days": ("i", 5, 40),
            "full_export_events_7d": ("i", 1, 6),
        },
        "competitor_migration_flight": {
            "days_to_renewal": ("i", 10, 100),
            "active_seat_ratio": ("u", 0.35, 0.8, 2),
            "seat_delta_30d_pct": ("u", -30, -6, 1),
            "api_5xx_rate_pct": ("u", 0.02, 1.1, 2),
            "exec_sponsor_login_gap_days": ("i", 14, 60),
            "full_export_events_7d": ("i", 2, 7),
        },
        "seat_contraction_downsize": {
            "days_to_renewal": ("i", 15, 150),
            "active_seat_ratio": ("u", 0.25, 0.6, 2),
            "seat_delta_30d_pct": ("u", -45, -15, 1),
            "api_5xx_rate_pct": ("u", 0.01, 0.8, 2),
            "exec_sponsor_login_gap_days": ("i", 3, 35),
            "full_export_events_7d": ("c", [0, 1], [0.7, 0.3]),
        },
    },
    "zero_day": {
        "description": "A webhook gateway regression raises 5xx rates; accounts near renewal start bulk exports.",
        "by_class": {
            "technical_reliability_churn": {
                "days_to_renewal": ("i", 8, 75),
                "api_5xx_rate_pct": ("u", 1.3, 5.5, 2),
                "full_export_events_7d": ("i", 2, 8),
            },
            "competitor_migration_flight": {
                "days_to_renewal": ("i", 8, 75),
                "full_export_events_7d": ("i", 2, 8),
            },
        },
        "notes": {
            "technical_reliability_churn": [
                "VP Eng escalated webhook 502 timeouts; team exported all workspaces",
                "Third incident ticket this week about gateway errors",
                "Customer asked for an RCA and paused their rollout",
            ],
            "competitor_migration_flight": [
                "Asked for a bulk schema export while trialling a rival sandbox",
                "Procurement requested contract end dates and data portability terms",
                "Champion mentioned a competitor proof of concept",
            ],
        },
    },
    "notes": {
        "healthy_or_seasonal_dip": [
            "Holiday PTO dip; champion happy",
            "Quarterly review went well",
            "Seats paused for interns leaving; expected",
            "New team onboarding next month",
        ],
        "technical_reliability_churn": [
            "Repeated complaints about API timeouts",
            "SDK retry bug still open after two releases",
            "Status page subscribers from this account doubled",
            "Integration owner asked about the SLA credit policy",
        ],
        "competitor_migration_flight": [
            "Asked how to export audit history",
            "Sponsor has not replied to the renewal email",
            "New CTO previously used another vendor",
            "Requested a shorter renewal term",
        ],
        "seat_contraction_downsize": [
            "Reorg announced; one team being dissolved",
            "Finance asked for a per-seat usage report",
            "Admin removed inactive users in bulk",
            "Budget freeze mentioned on the last call",
        ],
    },
    "generic_notes": [
        "No recent tickets",
        "Routine how-to question",
        "Billing address updated",
        "Feature request logged",
        "Password reset help",
        "Asked about the roadmap webinar",
    ],
    "pii": {},
    "regression": None,
    "evidence": (
        "series",
        "API 5xx rate, last 7 days",
        lambda row: ("% of calls", 0.3, row["api_5xx_rate_pct"], 1.2),
    ),
}

_REALTIME = "prod_realtime_inference"
_GPU_RATE_USD_HR = {"H100_80GB": 4.50, "L40S_48GB": 1.55, "RTX_PRO_6000": 1.20}


def _bill(rng: random.Random, row: Row, outcome: str) -> float:
    rate = _GPU_RATE_USD_HR[row["gpu_sku"]]
    if row["capacity_tier"] == "preemptible_spot":
        rate *= 1 - row["spot_discount_pct"] / 100
    return round(rate * rng.uniform(3, 40), 2)


FINOPS = {
    "slug": "nebius_gpu_finops",
    "name": "Cloud & AI GPU Cluster FinOps Autopilot",
    "id_column": "job_id",
    "id_prefix": "GPU",
    "value_at_risk_column": "projected_waste_or_sla_penalty_usd",
    "regression_column": "estimated_job_bill_usd",
    "free_text_column": "scheduler_sla_note",
    "policy": (
        "Migrate lora_ablation and batch_eval_sweep workloads with checkpoint_interval_mins <= 20 and "
        "deadline_slack_hrs >= 3.0 onto Preemptible Spot instances; right-size H100_80GB jobs using < 36 GB VRAM "
        "onto L40S_48GB unless scheduler_sla_note flags customer-facing realtime SLA."
    ),
    "classes": {
        "optimal_gpu_placement": "Job runs on a suitable GPU and capacity tier; nothing to change.",
        "spot_arbitrage_opportunity": "Interruptible job is paying on-demand prices and could run on preemptible capacity.",
        "vram_overprovisioned_waste": "Job uses a small part of an 80 GB GPU and could run on a smaller one.",
        "preemption_sla_violation_risk": "Job on preemptible capacity is likely to miss its deadline or SLA if preempted.",
    },
    "safe_classes": ["optimal_gpu_placement"],
    "columns": {
        "job_id": "GPU job identifier.",
        "workload_kind": "Type of workload.",
        "gpu_sku": "GPU model the job runs on.",
        "capacity_tier": "On-demand or preemptible (spot) capacity.",
        "avg_sm_util_pct": "Average GPU compute utilisation.",
        "vram_peak_gb": "Peak GPU memory used.",
        "checkpoint_interval_mins": "Minutes between checkpoints; 0 means none.",
        "deadline_slack_hrs": "Hours of slack before the job's deadline.",
        "spot_discount_pct": "Current preemptible discount against on-demand.",
        "projected_waste_or_sla_penalty_usd": "Money wasted or SLA penalty expected if nothing changes; the value at risk.",
        "scheduler_sla_note": "Free-text note from the scheduler or job owner.",
        "estimated_job_bill_usd": "Estimated bill for the job in US dollars at synthetic list rates (regression target).",
    },
    "levers": [
        {
            "column": "capacity_tier",
            "options": [
                opt("on_demand"),
                opt(
                    "preemptible_spot",
                    2.0,
                    0.0,
                    f"workload_kind != '{_REALTIME}' and deadline_slack_hrs >= 2.0",
                ),
            ],
        },
        {
            "column": "gpu_sku",
            "options": [
                opt("H100_80GB"),
                opt("L40S_48GB", 5.0, 0.0, "vram_peak_gb <= 44"),
                opt("RTX_PRO_6000", 5.0),
            ],
        },
        {"column": "checkpoint_interval_mins", "options": [opt(0), opt(10, 1.50), opt(20, 0.80)]},
    ],
    "defuse": {
        "capacity_tier": {
            "preemptible_spot": {"spot_arbitrage_opportunity": 0.90},
            "on_demand": {"preemption_sla_violation_risk": 0.90},
        },
        "gpu_sku": {
            "L40S_48GB": {"vram_overprovisioned_waste": 0.90},
            "RTX_PRO_6000": {"vram_overprovisioned_waste": 0.70},
        },
        "checkpoint_interval_mins": {
            10: {"preemption_sla_violation_risk": 0.70},
            20: {"preemption_sla_violation_risk": 0.45},
        },
    },
    "mix": {
        "baseline": {
            "optimal_gpu_placement": 0.66,
            "spot_arbitrage_opportunity": 0.12,
            "vram_overprovisioned_waste": 0.12,
            "preemption_sla_violation_risk": 0.10,
        },
        "zero_day": {
            "optimal_gpu_placement": 0.38,
            "spot_arbitrage_opportunity": 0.32,
            "vram_overprovisioned_waste": 0.20,
            "preemption_sla_violation_risk": 0.10,
        },
    },
    "base": {
        "workload_kind": (
            "c",
            [_REALTIME, "multinode_pretrain", "lora_ablation", "batch_eval_sweep"],
            [0.3, 0.2, 0.25, 0.25],
        ),
        "gpu_sku": ("c", ["H100_80GB", "L40S_48GB", "RTX_PRO_6000"], [0.45, 0.4, 0.15]),
        "capacity_tier": lambda rng, row: (
            "on_demand"
            if row["workload_kind"] in (_REALTIME, "multinode_pretrain")
            else rng.choices(["preemptible_spot", "on_demand"], [0.8, 0.2])[0]
        ),
        "avg_sm_util_pct": ("u", 55, 98, 1),
        "vram_peak_gb": lambda rng, row: round(
            rng.uniform(50, 78) if row["gpu_sku"] == "H100_80GB" else rng.uniform(16, 44), 1
        ),
        "checkpoint_interval_mins": lambda rng, row: (
            0 if row["workload_kind"] == _REALTIME else rng.choice([10, 20])
        ),
        "deadline_slack_hrs": lambda rng, row: (
            0.0 if row["workload_kind"] == _REALTIME else round(rng.uniform(2, 20), 1)
        ),
        "spot_discount_pct": ("u", 45, 72, 1),
        "projected_waste_or_sla_penalty_usd": ("u", 40, 950, 2),
    },
    "by_class": {
        "spot_arbitrage_opportunity": {
            "workload_kind": ("c", ["lora_ablation", "batch_eval_sweep"]),
            "gpu_sku": ("c", ["H100_80GB", "L40S_48GB"], [0.6, 0.4]),
            "capacity_tier": "on_demand",
            "avg_sm_util_pct": ("u", 50, 95, 1),
            "checkpoint_interval_mins": ("c", [10, 20], [0.6, 0.4]),
            "deadline_slack_hrs": ("u", 3, 18, 1),
            "projected_waste_or_sla_penalty_usd": ("u", 90, 420, 2),
        },
        "vram_overprovisioned_waste": {
            "workload_kind": ("c", ["lora_ablation", "batch_eval_sweep", _REALTIME], [0.4, 0.4, 0.2]),
            "gpu_sku": "H100_80GB",
            "avg_sm_util_pct": ("u", 15, 55, 1),
            "vram_peak_gb": ("u", 12, 35, 1),
            "projected_waste_or_sla_penalty_usd": ("u", 80, 380, 2),
        },
        "preemption_sla_violation_risk": {
            "workload_kind": ("c", [_REALTIME, "multinode_pretrain", "batch_eval_sweep"], [0.35, 0.35, 0.3]),
            "capacity_tier": "preemptible_spot",
            "avg_sm_util_pct": ("u", 60, 99, 1),
            "checkpoint_interval_mins": ("c", [0, 30, 60], [0.5, 0.3, 0.2]),
            "deadline_slack_hrs": ("u", 0, 2.5, 1),
            "projected_waste_or_sla_penalty_usd": ("u", 400, 2400, 2),
        },
    },
    "zero_day": {
        "description": "Preemptible discounts widen sharply while a team launches a wave of on-demand ablation sweeps.",
        "by_class": {
            "spot_arbitrage_opportunity": {
                "spot_discount_pct": ("u", 64, 82, 1),
                "projected_waste_or_sla_penalty_usd": ("u", 200, 800, 2),
            }
        },
        "notes": {
            "spot_arbitrage_opportunity": [
                "Ablation sweep launched on on-demand H100s; checkpoints go to object storage",
                "Batch eval queue, restartable, no customer deadline",
                "Owner says the sweep can resume from any checkpoint",
            ]
        },
    },
    "notes": {
        "optimal_gpu_placement": [
            "Customer-facing endpoint on reserved capacity",
            "Right-sized after last week's review",
            "Pretraining run pinned to on-demand by design",
            "Checkpointed sweep already on preemptible capacity",
        ],
        "spot_arbitrage_opportunity": [
            "Offline sweep; restart-safe",
            "Nightly evaluation job with generous deadline",
            "Interruptible fine-tune paying full price",
            "Research job; owner fine with preemption",
        ],
        "vram_overprovisioned_waste": [
            "Small adapter fine-tune on an 80 GB card",
            "Peak memory far below the card's capacity",
            "Batch size never raised after the model was shrunk",
            "Eval harness defaults to the largest GPU",
        ],
        "preemption_sla_violation_risk": [
            "Realtime endpoint moved to preemptible capacity by mistake",
            "No checkpoints configured; deadline tonight",
            "Multinode run cannot resume from a partial state",
            "Preempted twice today; deadline slack almost gone",
        ],
    },
    "generic_notes": [
        "No scheduler note",
        "Submitted via CI",
        "Default queue",
        "Owner on call",
        "Tagged for cost review",
        "Launched from a notebook",
    ],
    "pii": {},
    "regression": _bill,
    "evidence": (
        "series",
        "GPU memory in use",
        lambda row: (
            "GB",
            row["vram_peak_gb"] * 0.7,
            row["vram_peak_gb"] * 0.3,
            80.0 if row["gpu_sku"] == "H100_80GB" else 48.0,
        ),
    ),
}


CNC = {
    "slug": "cnc_yield_guard",
    "name": "Semiconductor & Precision CNC Yield Guard",
    "id_column": "lot_id",
    "id_prefix": "LOT",
    "value_at_risk_column": "lot_value_usd",
    "regression_column": None,
    "free_text_column": "shift_log_note",
    "policy": (
        "Alloy batch AL-7075-K9 exhibits micro-fracture chatter when tool_wear_cycles > 360 and "
        "spindle_vibration_rms > 2.4 or shift_log_note mentions high-frequency whine; reduce feed rate or swap "
        "tool before scrap."
    ),
    "classes": {
        "within_tolerance_spec": "Lot will pass metrology within tolerance.",
        "micro_fracture_scrap_hazard": "Tool chatter is likely to cause micro-fractures and scrap the lot.",
        "thermal_expansion_drift": "Dimensions are drifting because of heat in the part or coolant loop.",
        "accelerometer_noise_artifact": "Vibration reading is a sensor artefact; the lot itself is fine.",
    },
    "safe_classes": ["within_tolerance_spec", "accelerometer_noise_artifact"],
    "columns": {
        "lot_id": "Production lot identifier.",
        "alloy_batch_code": "Alloy and supplier batch of the stock material.",
        "spindle_vibration_rms": "Spindle vibration, RMS (mm/s).",
        "chamber_humidity_pct": "Relative humidity in the machining chamber.",
        "tool_wear_cycles": "Cycles run on the current cutting tool.",
        "coolant_temp_delta_c": "Coolant temperature rise across the cut (°C).",
        "feed_rate_delta_pct": "Feed-rate change against the programmed rate.",
        "preventive_tool_swap": "Whether the tool was swapped before this lot.",
        "lot_value_usd": "Value of the lot in US dollars; the value at risk.",
        "shift_log_note": "Free-text note from the machine operator's shift log.",
    },
    "levers": [
        {"column": "feed_rate_delta_pct", "options": [opt(0), opt(-12, 28.0), opt(-22, 58.0)]},
        {"column": "preventive_tool_swap", "options": [opt("false"), opt("true", 115.0)]},
    ],
    "defuse": {
        "feed_rate_delta_pct": {
            -12: {"micro_fracture_scrap_hazard": 0.50, "thermal_expansion_drift": 0.30},
            -22: {"micro_fracture_scrap_hazard": 0.75, "thermal_expansion_drift": 0.50},
        },
        "preventive_tool_swap": {"true": {"micro_fracture_scrap_hazard": 0.85}},
    },
    "mix": {
        "baseline": {
            "within_tolerance_spec": 0.68,
            "micro_fracture_scrap_hazard": 0.08,
            "thermal_expansion_drift": 0.12,
            "accelerometer_noise_artifact": 0.12,
        },
        "zero_day": {
            "within_tolerance_spec": 0.40,
            "micro_fracture_scrap_hazard": 0.32,
            "thermal_expansion_drift": 0.12,
            "accelerometer_noise_artifact": 0.16,
        },
    },
    "base": {
        "alloy_batch_code": ("c", ["AL-7075-A1", "AL-7075-K9", "TI-6AL4V-B4"], [0.5, 0.25, 0.25]),
        "spindle_vibration_rms": ("u", 0.6, 2.3, 2),
        "chamber_humidity_pct": ("u", 30, 55, 1),
        "tool_wear_cycles": ("i", 40, 380),
        "coolant_temp_delta_c": ("u", 0.5, 4.5, 1),
        "lot_value_usd": ("u", 2500, 8000, 2),
    },
    "by_class": {
        "micro_fracture_scrap_hazard": {
            "alloy_batch_code": ("c", ["AL-7075-K9", "TI-6AL4V-B4", "AL-7075-A1"], [0.6, 0.25, 0.15]),
            "spindle_vibration_rms": ("u", 2.0, 3.6, 2),
            "tool_wear_cycles": ("i", 300, 520),
            "coolant_temp_delta_c": ("u", 1.0, 6.0, 1),
        },
        "thermal_expansion_drift": {
            "alloy_batch_code": ("c", ["TI-6AL4V-B4", "AL-7075-A1", "AL-7075-K9"], [0.45, 0.3, 0.25]),
            "spindle_vibration_rms": ("u", 0.9, 2.6, 2),
            "chamber_humidity_pct": ("u", 48, 75, 1),
            "tool_wear_cycles": ("i", 80, 420),
            "coolant_temp_delta_c": ("u", 5.0, 11.0, 1),
        },
        "accelerometer_noise_artifact": {
            "spindle_vibration_rms": ("u", 2.6, 4.8, 2),
            "tool_wear_cycles": ("i", 20, 260),
        },
    },
    "zero_day": {
        "description": "A new AL-7075-K9 stock batch starts chattering on worn tools.",
        "by_class": {
            "micro_fracture_scrap_hazard": {
                "alloy_batch_code": "AL-7075-K9",
                "spindle_vibration_rms": ("u", 2.4, 3.8, 2),
                "tool_wear_cycles": ("i", 360, 540),
            }
        },
        "notes": {
            "micro_fracture_scrap_hazard": [
                "High-frequency whine on the K9 roughing pass",
                "Chatter marks visible on the first part of the lot",
                "Harmonic squeal started after the new stock was loaded",
            ]
        },
    },
    "notes": {
        "within_tolerance_spec": [
            "Nominal spindle load",
            "Optical metrology nominal",
            "First-article inspection passed",
            "Surface finish looks clean",
        ],
        "micro_fracture_scrap_hazard": [
            "Insert edge looks chipped",
            "Burr forming on exit edges",
            "Intermittent squeal under load",
            "Finish dulled since the last tool change",
        ],
        "thermal_expansion_drift": [
            "Coolant chiller alarm earlier in the shift",
            "Parts measuring long at the end of the run",
            "Chamber door left open; humid afternoon",
            "Warm-up cycle skipped after the break",
        ],
        "accelerometer_noise_artifact": [
            "Accelerometer cable re-seated twice today",
            "Vibration spikes while the spindle was idle",
            "Sensor mount found loose at handover",
            "Readings jump when the forklift passes",
        ],
    },
    "generic_notes": [
        "No log entry",
        "Routine run",
        "Shift handover completed",
        "Coolant topped up",
        "Program revision unchanged",
        "Chips cleared between lots",
    ],
    "pii": {},
    "regression": None,
    "evidence": (
        "spectrogram",
        "Spindle vibration spectrogram",
        lambda row: row["spindle_vibration_rms"] / 4.0,
    ),
}

TEMPLATES = [FINTECH, SUPPLY, CLINICAL, SAAS, FINOPS, CNC]
