export const API_BASE = "/api/v1";

export const streamUrl = (slug: string) => `${API_BASE}/workspaces/${encodeURIComponent(slug)}/stream`;

/** Absolute URL for a path the API serves under /assets (evidence images, connect samples). */
export const assetUrl = (path: string) => `${API_BASE}/assets/${path.replace(/^\/+/, "")}`;
