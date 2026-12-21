import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { REPO_ROOT } from "./support/env";

const GENERATED = path.join(REPO_ROOT, "datasets", "templates", "generated");
const template = JSON.parse(readFileSync(path.join(GENERATED, "saas_churn_guard.json"), "utf8")) as {
  target_column: string;
  value_at_risk_column: string;
  natural_language_policy: string;
  classes: string[];
  safe_classes: string[];
  class_descriptions: Record<string, string>;
  controllable_levers: { column: string; options: { value: string; direct_cost_usd: number }[] }[];
};

test("a CSV becomes a workspace that scores rows on the command center", async ({ page }) => {
  const name = `Churn e2e ${Date.now()}`;
  const slug = name.toLowerCase().replaceAll(" ", "_");
  const [engineering, commercial] = template.controllable_levers;
  if (!engineering || !commercial) throw new Error("The template needs two levers.");

  const pick = async (role: "radio" | "checkbox", name: string) => {
    const control = page.getByRole(role, { name });
    await page.locator("label").filter({ has: control }).click();
    await expect(control).toBeChecked();
  };

  await page.goto("/connect");
  await page.getByLabel(/Drop a file here, or choose one/).setInputFiles(path.join(GENERATED, "saas_churn_guard_stream.csv"));
  await expect(page.getByText(/saas_churn_guard_stream\.csv\s+has\s+[\d,]+\s*rows\s+and\s+12\s*columns/)).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Review schema", exact: true }).click();

  await expect(page.getByRole("heading", { name: "Say what each column is for" })).toBeVisible();
  await pick("radio", `Target column ${template.target_column}`);
  await pick("radio", `Value-at-risk column ${template.value_at_risk_column}`);
  await pick("checkbox", `Lever column ${engineering.column}`);
  await pick("checkbox", `Lever column ${commercial.column}`);
  const swarm = engineering.options.find((option) => option.direct_cost_usd > 0);
  if (swarm) await page.getByRole("textbox", { name: `Unit cost of ${engineering.column} ${swarm.value}, in dollars` }).fill(String(swarm.direct_cost_usd));

  await page.getByRole("button", { name: "Set anchors and policy" }).click();
  await expect(page.getByRole("heading", { name: "Name the workspace and state the rule" })).toBeVisible();
  await page.getByRole("textbox", { name: "Workspace name" }).fill(name);
  for (const className of template.classes) {
    await page.getByRole("textbox", { name: `Meaning of ${className}` }).fill(template.class_descriptions[className] ?? className);
  }
  for (const className of template.safe_classes) await pick("checkbox", `${className} is safe`);
  await page.getByRole("textbox", { name: "Policy" }).fill(template.natural_language_policy);

  await page.getByRole("button", { name: "Launch workspace" }).click();
  await page.waitForURL(new RegExp(`/\\?ws=${slug}$`), { timeout: 120_000 });

  await expect(page.getByRole("button", { name })).toBeVisible();
  await expect(page.getByRole("grid", { name: "Decisions" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("link", { name: "Command center" })).toHaveAttribute("aria-current", "page");
});
