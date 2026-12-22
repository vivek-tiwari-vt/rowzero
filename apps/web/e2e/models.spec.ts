import { expect, test } from "@playwright/test";
import { api, arrive, readyTeam } from "./support/app";
import { expectClean } from "./support/load";

test("make a better model, put it to work, put the old one back", async ({ page, browser, baseURL, isMobile }) => {
  test.setTimeout(480_000);
  const slug = await readyTeam(page);
  await arrive(page, slug, 1000);
  await page.goto(`/app/models?ws=${slug}`);
  await page.getByRole("button", { name: "Make a better one" }).click();

  const run = async () => (await api<{ kind: string; status: string }[]>(page, "GET", `/workspaces/${slug}/workflow-runs`)).find((one) => one.kind === "improve_models")?.status;
  await expect.poll(run, { timeout: 300_000, intervals: [2000] }).toMatch(/needs_you|done|failed|stopped/);
  expect(await run()).not.toBe("failed");
  // Declined here, so that putting a model to work is done by hand below.
  if ((await run()) === "needs_you") await page.getByRole("button", { name: "Not now" }).click();
  await expect.poll(run).not.toBe("needs_you");

  const put = page.getByRole("button", { name: "Put this model to work" });
  const jobs = page.locator('main a[href*="job="]');
  await expect(jobs.first()).toBeVisible();
  const addresses = await jobs.evaluateAll((links) => links.map((link) => link.getAttribute("href")!));
  let found = false;
  for (const address of addresses) {
    await page.goto(address);
    await expect(page.getByRole("heading", { name: "Put it to work" })).toBeVisible();
    found = await put.isVisible();
    if (found) break;
  }
  expect(found, "a tested model waits to take over in one of the jobs").toBe(true);

  const done = page.getByText("The change is in.");
  const holder = page.getByText(/does this job now\.$|^Nothing does this job yet\.$/);
  const before = await holder.innerText();
  await put.click();
  await expect(done).toBeVisible();
  await expect(holder).not.toHaveText(before);
  if (!isMobile) await expectClean(browser, baseURL!, page.url(), await page.context().storageState());
  await page.reload();
  // A model of one's own has its own row; what was built in, or nothing, is the last one.
  const made = before.match(/^(.*, no\. \d+), does this job now\.$/)?.[1];
  const back = made
    ? page.getByRole("listitem").filter({ hasText: `${made}, worked before.` }).getByRole("button", { name: "Put it back" })
    : page.getByRole("button", { name: /^(Give the job back|Stop using it)$/ });
  await back.click();
  await expect(done).toBeVisible();
  await expect(holder).toHaveText(before);
});
