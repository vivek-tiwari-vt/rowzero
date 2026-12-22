import { industry } from "./text.ts";

export const saas_churn_guard = industry({
  business: "Software subscriptions",
  noun: { one: "customer", many: "customers", id: "Customer" },
  idPrefix: "WSP",
  goesWell: "the customer renews",
  problems: {
    healthy_or_seasonal_dip: ["Staying, or just a quiet season", "Staying", "The customer is fine or only quiet for the season, and is expected to renew.", true],
    technical_reliability_churn: ["Errors are driving them away", "Errors", "The customer is leaving because the service keeps failing for them."],
    competitor_migration_flight: ["Competitor is winning them", "Competitor", "The customer is taking their data out and trying a rival product."],
    seat_contraction_downsize: ["Fewer seats at the next renewal", "Fewer seats", "The customer will stay but pay for far fewer people."],
  },
  columns: {
    quarterly_arr_at_risk_usd: ["Revenue this quarter", "{} of revenue this quarter"],
    days_to_renewal: ["Days until renewal", "{} until renewal", "day"],
    api_5xx_rate_pct: ["Requests that fail", "{} of their requests fail"],
    full_export_events_7d: ["Full data downloads", ["{} full data download in 7 days", "{} full data downloads in 7 days"]],
    seat_delta_30d_pct: ["Change in active users", { "+": "active users up {} in 30 days", "-": "active users down {} in 30 days", "0": "active users unchanged in 30 days" }],
    active_seat_ratio: ["Paid seats in use", "{} of paid seats in use", "share"],
    exec_sponsor_login_gap_days: ["Since their boss signed in", { "0": "their boss signed in today", "+": "their boss last signed in {} ago" }],
    engineering_intervention: ["Engineer help", { none: "no engineers assigned", dedicated_se_swarm: "a team of engineers is helping" }],
    commercial_bridge: ["Offer made", { none: "no special offer", seat_flex_60d: "offered 60 days of flexible seats", annual_10pct_lock: "offered 10% off a one-year contract" }],
    csm_ticket_digest: ["Support notes", "support noted: {}"],
    workspace_id: ["Customer number", "customer number {}"],
    ground_truth_label: ["What happened", "what happened: {}"],
  },
  values: {
    engineering_intervention: { none: "None", dedicated_se_swarm: "Team of engineers" },
    commercial_bridge: { none: "None", seat_flex_60d: "Flexible seats, 60 days", annual_10pct_lock: "10% off a one-year contract" },
  },
  fixes: {
    engineering_intervention: {
      none: ["Leave engineers off", "Leaving engineers off", "Left engineers off"],
      dedicated_se_swarm: ["Assign a team of engineers", "Assigning engineers", "Assigned engineers"],
    },
    commercial_bridge: {
      none: ["Make no offer", "Making no offer", "Made no offer"],
      seat_flex_60d: ["Offer flexible seats", "Offering flexible seats", "Offered flexible seats"],
      annual_10pct_lock: ["Offer 10% off a one-year contract", "Offering 10% off a one-year contract", "Offered 10% off a one-year contract"],
    },
  },
});
