import { expect, request, type FullConfig } from "@playwright/test";

const DEMO = "/api/v1/workspaces/fintech_checkout";

/** Gives the shared demo shop orders to show, then pauses it so that its pages can settle. */
export default async function globalSetup(config: FullConfig) {
  // Servers that are already running keep their data.
  if (process.env.E2E_BASE_URL) return;
  const api = await request.newContext({ baseURL: config.projects[0]!.use.baseURL });
  const control = async (action: "start" | "pause") => {
    const response = await api.post(`${DEMO}/stream/control`, { data: { action, speed_ms: 50 } });
    expect(response.ok(), `stream ${action}: ${response.status()}`).toBe(true);
  };
  await control("start");
  await expect
    .poll(
      async () => {
        const { stream } = (await (await api.get(DEMO)).json()) as { stream: { position: number; total: number } };
        return stream.position >= Math.min(60, stream.total);
      },
      { timeout: 120_000 },
    )
    .toBe(true);
  await control("pause");
  await api.dispose();
}
