import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { readyTeam } from "./support/app";
import { expectClean } from "./support/load";

const TOPICS = {
  Delivery: ["parcel", "courier", "shipment", "package", "tracking number"],
  Refund: ["money back", "refund", "charge", "payment", "credit note"],
  Account: ["password", "login", "email address", "profile", "username"],
};
const ASKS = ["Where is my", "I have a question about the", "Please help me with my", "Something is wrong with the"];
/** Sixty messages with their answer, one a line, none twice. */
const EXAMPLES = Object.entries(TOPICS)
  .flatMap(([answer, things]) => things.flatMap((thing) => ASKS.map((ask) => `${ask} ${thing}? | ${answer}`)))
  .join("\n");

test("train an AI of your own the simple way, download the sorter and open its page", async ({ page, browser, baseURL, isMobile }) => {
  test.setTimeout(600_000);
  const slug = await readyTeam(page);
  await page.goto(`/app/own-ai?ws=${slug}`);
  await page.getByRole("textbox", { name: "Name", exact: true }).fill("Message sorter");
  await page.getByRole("textbox", { name: "What should it do?" }).fill("Sort a customer's message into one of these topics.");
  await page.getByRole("textbox", { name: /The answers it chooses from/ }).fill(Object.keys(TOPICS).join("\n"));
  await page.getByRole("button", { name: "Create it" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Message sorter" })).toBeVisible();
  const sorter = page.getByRole("link", { name: /^Download sorter/ });
  await expect(sorter).toHaveCount(0);

  await page.getByRole("textbox", { name: /Type or paste examples/ }).fill(EXAMPLES);
  await page.getByRole("button", { name: "Add 60 examples" }).click();
  await expect(page.getByText("60 examples added.")).toBeVisible();

  const extras = page.getByRole("combobox", { name: "Extra examples for word counting" });
  await expect(extras).toBeDisabled();
  await expect(extras).toHaveValue("0");

  // The GPU step is refused, and says why.
  // The whole card is the target, so the input under it takes no click of its own.
  await page.locator("label", { hasText: "A model of your own" }).click();
  const simple = page.locator("label", { hasText: "Word counting" }).filter({ has: page.getByRole("checkbox") });
  await simple.click();
  await expect(extras).toHaveCount(0);
  await simple.click();
  await expect(extras).toBeDisabled();
  await expect(extras).toHaveValue("0");
  await expect(page.getByText(/No Nebius project is connected|not set a spending limit|fits no graphics card/).first()).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Leave out the model of your own" }).click();
  await page.getByRole("button", { name: "Train it, for $0.00" }).click();

  // It always asks before it is opened, at the top of the page.
  const open = page.getByRole("button", { name: /^Open it( to users)?$/ });
  await expect(open).toBeVisible({ timeout: 240_000 });

  // The private download works before the sorter has a public page.
  await expect(sorter).toHaveAccessibleDescription(/Keep the ZIP private.*words from your training examples.*README\.md/);
  const waiting = page.waitForEvent("download");
  await sorter.click();
  const download = await waiting;
  expect(download.suggestedFilename()).toBe("rowzero-sorter.zip");
  const zip = await readFile(await download.path());
  expect(zip.readUInt32LE(0)).toBe(0x04034b50);
  for (const file of ["model.json", "predict.py", "README.md", "report.json"]) expect(zip.includes(file)).toBe(true);

  await open.click();
  const key = page.getByRole("dialog", { name: "Your new access key" });
  const address = page.getByRole("link", { name: "Open its page" });
  // The page link can already be visible behind the one-time key dialog.
  await expect(key.or(address).first()).toBeVisible({ timeout: 60_000 });
  if (await key.isVisible()) await key.getByRole("button", { name: "Close" }).click();
  await expect(address).toBeVisible();
  if (!isMobile) await expectClean(browser, baseURL!, page.url(), await page.context().storageState());
  await address.click();
  await expect(page).toHaveURL(/\/ai\//);
  await page.getByRole("textbox", { name: "Ask it" }).fill("Where is my parcel?");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(page.getByText("You asked: Where is my parcel?")).toBeVisible();
  if (!isMobile) await expectClean(browser, baseURL!, page.url());
});
