import { industry } from "./text.ts";

export const cnc_yield_guard = industry({
  business: "Precision machining",
  noun: { one: "batch", many: "batches", id: "Batch" },
  idPrefix: "LOT",
  goesWell: "the batch passes inspection",
  problems: {
    within_tolerance_spec: ["Parts are the right size", "Good batch", "The batch will pass its size checks.", true],
    micro_fracture_scrap_hazard: ["Tiny cracks from tool shaking", "Cracks", "The cutting tool is shaking enough to crack the parts, so the batch would be thrown away."],
    thermal_expansion_drift: ["Sizes drifting with heat", "Heat drift", "Heat is making the parts or the cooling liquid expand, so sizes are slowly going wrong."],
    accelerometer_noise_artifact: ["False alarm from the sensor", "Sensor noise", "The shaking sensor is giving a wrong reading and the batch itself is fine.", true],
  },
  columns: {
    spindle_vibration_rms: ["Spindle shaking", "spindle shaking at {}", "mm/s"],
    tool_wear_cycles: ["Tool use", "a tool used for {}", "cycle"],
    coolant_temp_delta_c: ["Coolant warming", "coolant warmed by {}", "°C"],
    alloy_batch_code: ["Metal used", { "AL-7075-A1": "aluminium from lot A1", "AL-7075-K9": "aluminium from lot K9", "TI-6AL4V-B4": "titanium from lot B4" }],
    chamber_humidity_pct: ["Air humidity", "{} humidity in the machine"],
    feed_rate_delta_pct: ["Cutting speed change", { "+": "cutting {} faster than programmed", "-": "cutting {} slower than programmed", "0": "cutting at the programmed speed" }],
    preventive_tool_swap: ["Fresh tool fitted", { true: "a fresh tool was fitted first", false: "the tool was not changed" }],
    lot_value_usd: ["Batch value", "a batch worth {}"],
    shift_log_note: ["Operator's note", "the operator noted: {}"],
    lot_id: ["Batch number", "batch number {}"],
    ground_truth_label: ["What happened", "what happened: {}"],
  },
  values: {
    alloy_batch_code: { "AL-7075-A1": "Aluminium, lot A1", "AL-7075-K9": "Aluminium, lot K9", "TI-6AL4V-B4": "Titanium, lot B4" },
    preventive_tool_swap: { true: "Yes", false: "No" },
  },
  fixes: {
    feed_rate_delta_pct: {
      "0": ["Keep the cutting speed", "Keeping the cutting speed", "Kept the cutting speed"],
      "-12": ["Slow the cut by 12%", "Slowing the cut by 12%", "Slowed the cut by 12%"],
      "-22": ["Slow the cut by 22%", "Slowing the cut by 22%", "Slowed the cut by 22%"],
    },
    preventive_tool_swap: {
      false: ["Keep the current tool", "Keeping the current tool", "Kept the current tool"],
      true: ["Fit a fresh tool", "Fitting a fresh tool", "Fitted a fresh tool"],
    },
  },
});
