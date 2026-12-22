import { expect, test } from "@playwright/test";
import { addSampleBusiness, api } from "./support/app";

test("a second visitor cannot see the first one's business", async ({ page, browser }) => {
  const slug = await addSampleBusiness(page);
  const theirs = await browser.newContext();
  const other = await theirs.newPage();
  const listed = await api<{ slug: string }[]>(other, "GET", "/workspaces");
  expect(listed.map((one) => one.slug)).not.toContain(slug);
  for (const address of ["", "/decisions", "/insights"]) {
    const response = await other.request.get(`/api/v1/workspaces/${slug}${address}`);
    expect(response.status(), address || "the business").toBe(404);
  }
  await other.goto(`/app/orders?ws=${slug}`);
  // Nothing can be missed before the page has had its answer.
  await expect(other.getByText("This business could not be opened")).toBeVisible();
  await expect(other.getByText(/Bakery/)).toHaveCount(0);
  await expect(other.locator("main [data-order]")).toHaveCount(0);
  await theirs.close();
});
