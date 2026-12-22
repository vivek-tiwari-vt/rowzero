import { randomUUID } from "node:crypto";
import { expect, type Page, type Request } from "@playwright/test";

/** A call as the page makes it: through the web server, with the browser's cookies. */
export async function api<T>(page: Page, method: "GET" | "POST" | "PUT", path: string, data?: unknown): Promise<T> {
  const response = await page.request.fetch(`/api/v1${path}`, { method, data });
  expect(response.ok(), `${method} ${path}: ${response.status()}`).toBe(true);
  return (await response.json()) as T;
}

interface Stream {
  position: number;
  total: number;
}
export interface Order {
  id: string;
  external_row_id: string;
  execution_status: string;
}

export const streamOf = async (page: Page, slug: string) => (await api<{ stream: Stream }>(page, "GET", `/workspaces/${slug}`)).stream;
export const waitingOrders = async (page: Page, slug: string) =>
  (await api<{ decisions: Order[] }>(page, "GET", `/workspaces/${slug}/decisions?waiting=true&limit=100`)).decisions;

const control = (page: Page, slug: string, action: "start" | "pause") =>
  api(page, "POST", `/workspaces/${slug}/stream/control`, { action, speed_ms: 50 });

/** Lets `rows` more orders arrive, then pauses, so nothing changes under the test. */
export async function arrive(page: Page, slug: string, rows: number) {
  const { position, total } = await streamOf(page, slug);
  const wanted = Math.min(total, position + rows);
  await control(page, slug, "start");
  // NVIDIA's model in a container on a laptop checks about two orders a second.
  await expect.poll(async () => (await streamOf(page, slug)).position, { timeout: 240_000 }).toBeGreaterThanOrEqual(wanted);
  await control(page, slug, "pause");
}

/** Lets orders arrive until one waits for an answer. */
export async function untilOneWaits(page: Page, slug: string) {
  await control(page, slug, "start");
  await expect.poll(async () => (await waitingOrders(page, slug)).length, { timeout: 90_000 }).toBeGreaterThan(0);
  await control(page, slug, "pause");
}

/** Signs this browser into a fresh sample team, as its admin, and answers the slug of its private business. */
export async function readyTeam(page: Page): Promise<string> {
  await page.goto("/signin");
  await page.getByRole("button", { name: "Try a ready-made team" }).click();
  await page.waitForURL(/\/app(\?|$)/);
  const own = (await api<{ slug: string; is_yours: boolean }[]>(page, "GET", "/workspaces")).find((one) => one.is_yours);
  expect(own, "the team's own business").toBeTruthy();
  return own!.slug;
}

/** Adds a sample table through "Add your data", which makes a business only this visitor sees. */
export async function addSampleBusiness(page: Page): Promise<string> {
  await page.goto("/app/add");
  await page.getByRole("button", { name: /A bakery.s deliveries/ }).click();
  await page.getByRole("button", { name: "Say what trouble is", exact: true }).click();
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await page.getByRole("button", { name: "Open Orders" }).click();
  await page.waitForURL(/\/app\/orders\?.*ws=/);
  return new URL(page.url()).searchParams.get("ws")!;
}

/** Values for an account that exists only in this run. */
export function newPerson() {
  const id = randomUUID().slice(0, 12);
  return { name: `Test ${id}`, team: `Team ${id}`, email: `e2e-${id}@example.com`, password: randomUUID() };
}

const busy = '[aria-busy="true"]:visible, div[aria-hidden="true"].bg-subtle.rounded-sm:visible';

/** Call before `goto`: counts the calls in flight. The answer waits until the page shows its finished self. */
export function watchSettling(page: Page) {
  const pending = new Set<Request>();
  page.on("request", (request) => {
    if (request.resourceType() !== "eventsource" && !request.url().endsWith("/stream")) pending.add(request);
  });
  page.on("requestfinished", (request) => pending.delete(request));
  page.on("requestfailed", (request) => pending.delete(request));
  return async () => {
    await expect(page.locator("h1").first()).toBeVisible();
    let before = "";
    // Two looks half a second apart that agree, with nothing loading.
    await expect
      .poll(
        async () => {
          await page.evaluate(() => document.fonts.ready.then(() => new Promise((done) => requestAnimationFrame(() => done(null)))));
          const now = await page.evaluate(() => {
            const scroller = document.querySelector("main") ?? document.body;
            return `${document.querySelectorAll("*").length}:${scroller.scrollHeight}`;
          });
          const quiet = pending.size === 0 && (await page.locator(busy).count()) === 0;
          const same = quiet && now === before;
          before = quiet ? now : "";
          return same;
        },
        { intervals: [500], timeout: 30_000, message: "the page never settled" },
      )
      .toBe(true);
  };
}
