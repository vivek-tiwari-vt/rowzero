import { expect, test } from "@playwright/test";
import { addSampleBusiness, newPerson } from "./support/app";
import { expectClean } from "./support/load";

test("sign up, add data, invite, sign out, sign in, delete the account", async ({ page, browser, baseURL, isMobile }) => {
  test.setTimeout(360_000);
  const person = newPerson();
  await page.goto("/signup");
  await page.locator("input[name=name]").fill(person.name);
  await page.locator("input[name=email]").fill(person.email);
  await page.locator("input[name=password]").fill(person.password);
  await page.locator("input[name=team_name]").fill(person.team);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL(/\/app(\?|$)/);

  const slug = await addSampleBusiness(page);

  await page.goto(`/app/team?ws=${slug}`);
  await page.getByRole("button", { name: "Make an invite link" }).click();
  const link = await page.getByRole("textbox", { name: "Invite link" }).inputValue();
  const invited = await browser.newContext();
  const other = await invited.newPage();
  await other.goto(link);
  await expect(other.getByRole("heading", { level: 1, name: `Join ${person.team}` })).toBeVisible();
  await invited.close();

  // The walk is a guest: members, invites, sessions and the join page are measured here.
  if (!isMobile) {
    const signedIn = await page.context().storageState();
    await expectClean(browser, baseURL!, `/app/team?ws=${slug}`, signedIn);
    await expectClean(browser, baseURL!, `/app/account?ws=${slug}`, signedIn);
    await expectClean(browser, baseURL!, link);
  }

  const account = page.getByRole("button", { name: `Account: ${person.name}` });
  await account.click();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(account).toHaveCount(0);

  await page.goto("/signin");
  await page.locator("input[name=email]").fill(person.email);
  await page.locator("input[name=password]").fill(person.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL(/\/app(\?|$)/);
  await expect(account).toBeVisible();

  await page.goto("/app/account");
  await page.getByRole("button", { name: "Delete my account" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete your account?" });
  await dialog.locator("input[name=password]").fill(person.password);
  await dialog.getByRole("button", { name: "Delete for good" }).click();
  await page.waitForURL(/\/app(\?|$)/);
  await expect(account).toHaveCount(0);
});
