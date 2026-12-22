// Writes the two sample tables of "Add your data". A fixed seed, so a run changes nothing: `node scripts/make-samples.mjs`.
// Made up, no personal details. No "None", "NA" or "null": the server reads those as empty cells.
// Each holds a pattern a model can find; src/lib/connectDraftSamples.test.ts checks it.
import { writeFileSync } from "node:fs";

let seed = 7;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const pick = (list) => list[Math.floor(random() * list.length)];
const between = (low, high) => low + Math.floor(random() * (high - low + 1));
const ROWS = 200;

function write(name, head, row) {
  const rows = Array.from({ length: ROWS }, (_, at) => row(String(at + 1).padStart(3, "0")));
  writeFileSync(new URL(`../public/samples/${name}.csv`, import.meta.url), [head, ...rows].map((cells) => cells.join(",")).join("\n") + "\n");
}

write("bakery_deliveries", ["delivery_id", "route", "weather", "van", "leaves", "boxes", "order_value_usd", "outcome"], (number) => {
  const route = pick(["Old town", "Ring road", "Harbour", "Hill"]);
  const weather = pick(["Dry", "Dry", "Rain"]);
  const van = pick(["Cargo bike", "Small van", "Large van"]);
  const leaves = pick(["Early", "Usual"]);
  const boxes = between(2, 40);
  const isHard = (weather === "Rain" && van === "Cargo bike") || (route === "Ring road" && leaves === "Usual") || (boxes > 24 && van !== "Large van");
  const late = random() < (isHard ? 0.92 : 0.04);
  return [`D-${number}`, route, weather, van, leaves, boxes, boxes * between(9, 14), late ? "Late" : "On time"];
});

write("workshop_bookings", ["booking_id", "workshop", "days_ahead", "deposit", "reminder", "past_visits", "price_usd", "outcome"], (number) => {
  const workshop = pick(["Pottery", "Woodwork", "Weaving"]);
  const days = between(1, 45);
  const deposit = pick(["Not paid", "Paid"]);
  const reminder = pick(["Not sent", "Email", "Text"]);
  const visits = pick([0, 0, 1, 2, 3, 5, 8]);
  const isDoubtful = (deposit === "Not paid" && days > 14) || (visits === 0 && reminder === "Not sent");
  const noShow = random() < (isDoubtful ? 0.9 : 0.04);
  return [`B-${number}`, workshop, days, deposit, reminder, visits, pick([35, 48, 60, 95, 140]), noShow ? "No-show" : "Came"];
});
