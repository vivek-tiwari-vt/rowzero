export const API_BASE = (process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000/api/v1").replace(/\/$/, "");

export const streamUrl = (slug: string) => `${API_BASE}/workspaces/${encodeURIComponent(slug)}/stream`;

/** Absolute URL for a path the API serves under /assets (evidence images, connect samples). */
export const assetUrl = (path: string) => `${API_BASE}/assets/${path.replace(/^\/+/, "")}`;
