export const API_BASE = "/api/v1";

export const streamUrl = (slug: string) => `${API_BASE}/workspaces/${encodeURIComponent(slug)}/stream`;

/** Absolute URL for a path the API serves under /assets (evidence images, connect samples). */
export const assetUrl = (path: string) => `${API_BASE}/assets/${path.replace(/^\/+/, "")}`;

/** The record's filters as a query, for the list and its download. */
export function activityQuery(workspace: string | null, kinds: readonly string[], more: Record<string, string> = {}): string {
  const query = new URLSearchParams(more);
  if (workspace) query.set("workspace", workspace);
  for (const kind of kinds) query.append("kind", kind);
  return query.size ? `?${query}` : "";
}

export const activityCsvUrl = (workspace: string | null, kinds: readonly string[], q = "") => `${API_BASE}/activity.csv${activityQuery(workspace, kinds, q ? { q } : {})}`;
export const dataCsvUrl = (versionId: string) => `${API_BASE}/data-versions/${encodeURIComponent(versionId)}.csv`;
export const ownModelDownloadUrl = (modelId: string) => `${API_BASE}/own-models/${encodeURIComponent(modelId)}/download`;
