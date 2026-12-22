import { expect, test } from "@playwright/test";
import { api, readyTeam, untilOneWaits, waitingOrders, type Order } from "./support/app";

test("the practice order book changes once per fix", async ({ page }) => {
  const slug = await readyTeam(page);
  await api(page, "PUT", `/workspaces/${slug}/apps/practice_orders`, { is_on: true });
  await untilOneWaits(page, slug);
  const order: Order = (await waitingOrders(page, slug))[0]!;
  const changes = async () =>
    (await api<{ external_row_id: string }[]>(page, "GET", `/workspaces/${slug}/practice-orders`)).filter((one) => one.external_row_id === order.external_row_id).length;
  expect(await changes()).toBe(0);

  await api(page, "POST", `/decisions/${order.id}/approve`, { action_index: 0 });
  await expect.poll(changes).toBe(1);
  const again = await page.request.post(`/api/v1/decisions/${order.id}/approve`, { data: { action_index: 0 } });
  expect(again.status()).toBe(409);
  expect(await changes()).toBe(1);

  await page.goto(`/app/apps?ws=${slug}`);
  const book = page.getByRole("table", { name: "What the practice book has changed" });
  await expect(book.locator(`[title="${order.external_row_id}"]`)).toHaveCount(1);
});
