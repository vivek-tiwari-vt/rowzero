import { industry } from "./text.ts";

export const clinical_readmission = industry({
  business: "Hospital discharge",
  noun: { one: "patient", many: "patients", id: "Patient" },
  idPrefix: "ENC",
  goesWell: "the patient recovers at home",
  problems: {
    stable_home_recovery: ["Recovers well at home", "Recovers well", "The patient gets better at home and does not have to come back within 30 days.", true],
    med_nonadherence_relapse: ["Missed medicines after going home", "Missed medicines", "The patient comes back because new medicines were not picked up or not taken as told."],
    fluid_overload_decompensation: ["Fluid build-up again", "Fluid build-up", "The patient comes back with too much fluid in the body, often after heart or kidney trouble."],
    missed_followup_transit_gap: ["Missed follow-up visit", "Missed follow-up", "The patient cannot get to the next visit because of distance or transport, and gets worse."],
  },
  columns: {
    bnp_discharge: ["Heart strain test", "a heart strain test result of {}"],
    med_added_count: ["New medicines", ["{} new medicine", "{} new medicines"]],
    primary_dx_group: ["Main reason for the stay", { heart_failure: "treated for heart failure", aki_renal: "treated for a kidney injury", copd_flare: "treated for a lung disease flare-up", post_op_ortho: "recovering from bone or joint surgery" }],
    egfr_delta_pct: ["Change in kidney function", { "+": "kidney function up {} during the stay", "-": "kidney function down {} during the stay", "0": "kidney function unchanged during the stay" }],
    active_med_count: ["Medicines in total", ["{} medicine to take", "{} medicines to take"]],
    los_days: ["Days in hospital", "{} in hospital", "day"],
    lives_alone: ["Lives alone", { true: "lives alone", false: "does not live alone" }],
    pharmacy_distance_km: ["Distance to a pharmacy", "{} from the nearest pharmacy"],
    followup_protocol: ["Follow-up plan", { standard_14d: "a usual visit after 14 days", telehealth_48h: "a video call within 2 days", visiting_rn_48h: "a nurse home visit within 2 days" }],
    pharmacy_fulfillment: ["Getting the medicines", { retail_pickup: "picks up medicines at a pharmacy", bedside_meds_to_beds: "gets medicines before leaving" }],
    preventable_readmission_cost_usd: ["Cost if they come back", "a return stay would cost {}"],
    discharge_nurse_note: ["Nurse's note", "the nurse noted: {}"],
    patient_phone: ["Patient phone", "phone {}"],
    encounter_id: ["Stay number", "stay number {}"],
    ground_truth_label: ["What happened", "what happened: {}"],
  },
  values: {
    primary_dx_group: { heart_failure: "Heart failure", aki_renal: "Kidney injury", copd_flare: "Lung disease flare-up", post_op_ortho: "Bone or joint surgery" },
    lives_alone: { true: "Yes", false: "No" },
    followup_protocol: { standard_14d: "Visit after 14 days", telehealth_48h: "Video call within 2 days", visiting_rn_48h: "Nurse visit within 2 days" },
    pharmacy_fulfillment: { retail_pickup: "Pharmacy pick-up", bedside_meds_to_beds: "Given before leaving" },
  },
  fixes: {
    followup_protocol: {
      standard_14d: ["Keep the 14-day visit", "Keeping the 14-day visit", "Kept the 14-day visit"],
      telehealth_48h: ["Book a video call within 2 days", "Booking a video call", "Booked a video call"],
      visiting_rn_48h: ["Book a nurse visit within 2 days", "Booking a nurse visit", "Booked a nurse visit"],
    },
    pharmacy_fulfillment: {
      retail_pickup: ["Send to a pharmacy", "Sending to a pharmacy", "Sent to a pharmacy"],
      bedside_meds_to_beds: ["Bring medicines to the bed", "Bringing medicines to the bed", "Brought medicines to the bed"],
    },
  },
});
