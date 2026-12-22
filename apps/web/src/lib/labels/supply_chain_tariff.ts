import { industry } from "./text.ts";

export const supply_chain_tariff = industry({
  business: "Freight and customs",
  noun: { one: "shipment", many: "shipments", id: "Shipment" },
  idPrefix: "SHP",
  goesWell: "the shipment arrives on time",
  problems: {
    on_time_clear: ["Arrives on time", "On time", "The shipment gets through customs and arrives as planned.", true],
    customs_inspection_hold: ["Held for a customs check", "Customs hold", "Customs will pull the shipment aside to inspect it by hand, which delays it."],
    cold_chain_spoilage_hazard: ["Cold goods at risk of spoiling", "Spoilage", "Goods that must stay cold will run out of safe time before they are released."],
    missed_intermodal_handoff: ["Misses the next truck or train", "Missed pickup", "The shipment lands too late for the truck or train that should carry it onward."],
  },
  columns: {
    cargo_value_usd: ["Cargo value", "cargo worth {}"],
    cold_chain_margin_hrs: ["Safe cold time left", "{} of safe cold time left", "hour"],
    port_vessel_queue: ["Queue at arrival", ["{} ship or plane waiting ahead", "{} ships or planes waiting ahead"]],
    hs_tariff_code: ["Kind of goods", { "HS-0709-AGRI": "carrying fresh produce", "HS-3002-BIO": "carrying biological medicines", "HS-8471-GPU": "carrying computer hardware", "HS-9018-MED": "carrying medical instruments" }],
    entry_hub: ["Arrives at", { EWR: "arriving at Newark", RTM: "arriving at Rotterdam", ORD: "arriving at Chicago", YYZ: "arriving at Toronto" }],
    origin_port: ["Leaves from", { SGSIN: "from Singapore", NLRTM: "from Rotterdam", CNSHA: "from Shanghai", BRSSZ: "from Santos", INNSA: "from Nhava Sheva" }],
    carrier_tier: ["Transport speed", { standard: "on standard transport", priority_air: "on priority air freight" }],
    pre_clear_broker: ["Cleared in advance", { true: "cleared by a broker in advance", false: "not cleared in advance" }],
    expected_delay_hrs: ["Expected delay", "{} of delay expected", "hour"],
    customs_bulletin_note: ["Customs notice", "notice: {}"],
    shipment_id: ["Shipment number", "shipment number {}"],
    ground_truth_label: ["What happened", "what happened: {}"],
  },
  values: {
    hs_tariff_code: { "HS-0709-AGRI": "Fresh produce", "HS-3002-BIO": "Biological medicines", "HS-8471-GPU": "Computer hardware", "HS-9018-MED": "Medical instruments" },
    entry_hub: { EWR: "Newark", RTM: "Rotterdam", ORD: "Chicago", YYZ: "Toronto" },
    origin_port: { SGSIN: "Singapore", NLRTM: "Rotterdam", CNSHA: "Shanghai", BRSSZ: "Santos", INNSA: "Nhava Sheva" },
    carrier_tier: { standard: "Standard", priority_air: "Priority air" },
    pre_clear_broker: { true: "Yes", false: "No" },
  },
  fixes: {
    entry_hub: {
      EWR: ["Send through Newark", "Sending through Newark", "Sent through Newark"],
      RTM: ["Send through Rotterdam", "Sending through Rotterdam", "Sent through Rotterdam"],
      ORD: ["Send through Chicago", "Sending through Chicago", "Sent through Chicago"],
      YYZ: ["Send through Toronto", "Sending through Toronto", "Sent through Toronto"],
    },
    carrier_tier: {
      standard: ["Move to standard transport", "Moving to standard transport", "Moved to standard transport"],
      priority_air: ["Upgrade to priority air", "Upgrading to priority air", "Upgraded to priority air"],
    },
    pre_clear_broker: {
      false: ["Skip advance clearance", "Skipping advance clearance", "Skipped advance clearance"],
      true: ["Ask a broker to pre-clear", "Asking a broker to pre-clear", "Asked a broker to pre-clear"],
    },
  },
});
