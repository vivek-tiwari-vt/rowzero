/** What a source's licence lets a person do. Mirrors `licence_use` in services/own_ai/hub.py. */
import type { Credit, HubModel } from "../api/types.ts";

const OPEN = new Set(["apache-2.0", "mit", "bsd", "bsd-2-clause", "bsd-3-clause", "openmdw-1.1"]);

export function licenceUse(licence: string | null): HubModel["licence_use"] {
  const name = (licence ?? "").toLowerCase();
  if (name.includes("-nc") || name.includes("noncommercial") || name.includes("non-commercial")) return "not_for_business";
  return OPEN.has(name) ? "open" : "read_first";
}

/** What to say beside a source before and after it is brought in. */
export function sourceNote(licence: string | null): string {
  if (licence === null) return "No licence is stated. You can try it, but confirm you may use it before opening to users.";
  if (licenceUse(licence) === "not_for_business") return `${licence} is not for business: you can try it, but it cannot be opened to users.`;
  return `Licence: ${licence}.`;
}

/** The same for a visitor, who has nothing to confirm or to open. */
export const visitorNote = (licence: string | null): string => (licence === null ? "Its source states no licence." : `Licence: ${licence}.`);

/** The source that keeps an AI from being opened because of its licence, if one does. */
export const blockedBy = (credits: readonly Credit[]): Credit | undefined => credits.find((c) => c.licence !== null && licenceUse(c.licence) === "not_for_business");
