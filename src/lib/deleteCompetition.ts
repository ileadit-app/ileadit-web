import { httpsCallable } from "firebase/functions";
import { getFunctionsClient } from "./functions";
import { toManageCompetitionFailure, type ManageCompetitionFailure } from "./manageCompetitionErrors";

/**
 * Wrapper for the `deleteCompetition` callable (engine branch
 * `engine/manage-competitions-1`, Ivor, not deployed). Contract:
 *
 *   deleteCompetition({ competitionId }) -> { deleted: true }
 *
 * Allowed only before the competition starts; the engine removes members who
 * joined. Refusals: `failed-precondition`/`already-started`,
 * `permission-denied`/`not-authorized`, `not-found`.
 *
 * Success is only reported when the callable returns `deleted: true`; any
 * other response shape is a failure, never a silent success.
 *
 * NEVER call `httpsCallable(..., "deleteCompetition")` from a component.
 */
export type DeleteCompetitionOutcome =
  | { status: "success" }
  | { status: "failure"; failure: ManageCompetitionFailure };

export async function deleteCompetition(competitionId: string): Promise<DeleteCompetitionOutcome> {
  try {
    const callable = httpsCallable<{ competitionId: string }, { deleted?: unknown }>(
      getFunctionsClient(),
      "deleteCompetition",
    );
    const result = await callable({ competitionId });
    if (result.data?.deleted !== true) {
      return { status: "failure", failure: { reason: "unknown", field: null, code: null, cause: result.data } };
    }
    return { status: "success" };
  } catch (error) {
    return { status: "failure", failure: toManageCompetitionFailure(error) };
  }
}
