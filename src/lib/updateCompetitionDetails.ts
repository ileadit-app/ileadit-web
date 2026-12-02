import { httpsCallable } from "firebase/functions";
import { getFunctionsClient } from "./functions";
import { toManageCompetitionFailure, type ManageCompetitionFailure } from "./manageCompetitionErrors";

/**
 * Wrapper for the `updateCompetitionDetails` callable (engine branch
 * `engine/manage-competitions-1`, Ivor, not deployed). Built against the
 * WEB-MANAGE-COMPS-1 contract:
 *
 *   updateCompetitionDetails({ competitionId, name?, description?, imageUrl?,
 *     backgroundImageUrl?, startTime?, durationDays? }) -> { ok: true }
 *
 * - At least one field besides the id.
 * - `imageUrl` / `backgroundImageUrl`: a URL, or `null` to clear.
 * - `startTime` is an ISO-8601 string (this wrapper converts a `Date`),
 *   `durationDays` an int; both only before the competition starts.
 *
 * Only keys the caller actually passes go on the wire. `undefined` means
 * "leave alone" and the key is omitted (the Functions SDK would encode it as
 * null, which the engine's strict schemas refuse). `null` is meaningful only
 * for the two image fields, where it means "remove".
 *
 * NEVER call `httpsCallable(..., "updateCompetitionDetails")` from a
 * component; go through this function.
 */
export interface UpdateCompetitionDetailsInput {
  competitionId: string;
  name?: string;
  description?: string;
  imageUrl?: string | null;
  backgroundImageUrl?: string | null;
  startTime?: Date;
  durationDays?: number;
}

export type UpdateCompetitionDetailsOutcome =
  | { status: "success" }
  | { status: "failure"; failure: ManageCompetitionFailure };

/** The wire payload, or `null` when the caller passed nothing to change. */
export function buildUpdatePayload(input: UpdateCompetitionDetailsInput): Record<string, unknown> | null {
  const changes: Record<string, unknown> = {
    ...(input.name !== undefined ? { name: input.name } : {}),
    ...(input.description !== undefined ? { description: input.description } : {}),
    ...(input.imageUrl !== undefined ? { imageUrl: input.imageUrl } : {}),
    ...(input.backgroundImageUrl !== undefined ? { backgroundImageUrl: input.backgroundImageUrl } : {}),
    ...(input.startTime !== undefined ? { startTime: input.startTime.toISOString() } : {}),
    ...(input.durationDays !== undefined ? { durationDays: input.durationDays } : {}),
  };
  if (Object.keys(changes).length === 0) return null;
  return { competitionId: input.competitionId, ...changes };
}

export async function updateCompetitionDetails(
  input: UpdateCompetitionDetailsInput,
): Promise<UpdateCompetitionDetailsOutcome> {
  const payload = buildUpdatePayload(input);
  if (!payload) {
    return {
      status: "failure",
      failure: { reason: "nothing-to-change", field: null, code: null, cause: null },
    };
  }
  try {
    const callable = httpsCallable(getFunctionsClient(), "updateCompetitionDetails");
    await callable(payload);
    return { status: "success" };
  } catch (error) {
    return { status: "failure", failure: toManageCompetitionFailure(error) };
  }
}
