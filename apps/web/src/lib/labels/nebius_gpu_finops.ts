import { industry } from "./text.ts";

export const nebius_gpu_finops = industry({
  business: "Cloud computing bill",
  noun: { one: "job", many: "jobs", id: "Job" },
  idPrefix: "GPU",
  goesWell: "the job is set up right",
  problems: {
    optimal_gpu_placement: ["Running where it should", "Well placed", "The job is on a fitting chip at a fitting price, so nothing needs to change.", true],
    spot_arbitrage_opportunity: ["Paying full price for no reason", "Paying too much", "The job could safely be paused, yet it pays full price instead of the cheaper rate."],
    vram_overprovisioned_waste: ["Chip is much bigger than needed", "Chip too big", "The job uses a small part of a large chip's memory and would fit on a smaller one."],
    preemption_sla_violation_risk: ["Deadline at risk on the cheap rate", "Deadline at risk", "The job runs at a cheaper rate, so its chip can be taken away and it would finish late."],
  },
  columns: {
    projected_waste_or_sla_penalty_usd: ["Money at stake", "{} at stake"],
    avg_sm_util_pct: ["How busy the chip is", "the chip is {} busy"],
    vram_peak_gb: ["Most chip memory used", "at most {} of chip memory used", "GB"],
    gpu_sku: ["Chip", { H100_80GB: "on an H100 chip with 80 GB", L40S_48GB: "on an L40S chip with 48 GB", RTX_PRO_6000: "on an RTX PRO 6000 chip" }],
    capacity_tier: ["Price type", { on_demand: "paying full price", preemptible_spot: "on the cheaper rate, where the chip can be taken away" }],
    deadline_slack_hrs: ["Spare time", "{} to spare before the deadline", "hour"],
    checkpoint_interval_mins: ["Progress saved every", { "0": "progress is never saved", "+": "progress saved every {}" }],
    workload_kind: ["Kind of work", { batch_eval_sweep: "a batch of model tests", lora_ablation: "a small training test", multinode_pretrain: "a large training run", prod_realtime_inference: "answering customers live" }],
    spot_discount_pct: ["Cheaper rate discount", "the cheaper rate is {} off"],
    estimated_job_bill_usd: ["Expected bill", "a bill of about {}"],
    scheduler_sla_note: ["Note", "note: {}"],
    job_id: ["Job number", "job number {}"],
    ground_truth_label: ["What it turned out to be", "turned out to be: {}"],
  },
  values: {
    workload_kind: { batch_eval_sweep: "Model tests", lora_ablation: "Small training test", multinode_pretrain: "Large training run", prod_realtime_inference: "Live customer answers" },
    gpu_sku: { H100_80GB: "H100, 80 GB", L40S_48GB: "L40S, 48 GB", RTX_PRO_6000: "RTX PRO 6000" },
    capacity_tier: { on_demand: "Full price", preemptible_spot: "Cheaper, can stop" },
    checkpoint_interval_mins: { "0": "Never" },
  },
  fixes: {
    capacity_tier: {
      on_demand: ["Move to full price", "Moving to full price", "Moved to full price"],
      preemptible_spot: ["Move to the cheaper rate", "Moving to the cheaper rate", "Moved to the cheaper rate"],
    },
    gpu_sku: {
      H100_80GB: ["Move to the H100 chip", "Moving to the H100 chip", "Moved to the H100 chip"],
      L40S_48GB: ["Move to the smaller L40S chip", "Moving to the L40S chip", "Moved to the L40S chip"],
      RTX_PRO_6000: ["Move to the RTX PRO 6000 chip", "Moving to the RTX PRO 6000", "Moved to the RTX PRO 6000"],
    },
    checkpoint_interval_mins: {
      "0": ["Turn off progress saving", "Turning off progress saving", "Turned off progress saving"],
      "10": ["Set progress saves to 10 minutes", "Setting saves to 10 minutes", "Set saves to every 10 minutes"],
      "20": ["Set progress saves to 20 minutes", "Setting saves to 20 minutes", "Set saves to every 20 minutes"],
    },
  },
});
