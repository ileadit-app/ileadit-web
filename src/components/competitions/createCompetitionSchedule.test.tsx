import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { CreateCompetitionForm } from "./CreateCompetitionForm";
import { CompetitionEditor } from "@/components/admin/competitions/CompetitionEditor";
import { normalizeCompetition } from "@/lib/manageCompetitions";
import { DURATION_OUT_OF_RANGE_MESSAGE, START_TIME_IN_PAST_MESSAGE } from "@/lib/competitionScheduleRules";
import { VISIBILITY_CONFIRM_LABEL } from "@/lib/createCompetitionVisibility";

/**
 * Create and edit must reject the same bad schedules and accept the same good
 * ones, because both use `competitionScheduleRules.ts` (WEB-CREATE-GUARD-REFRESH).
 * One case table drives BOTH real forms, so a rule loosened or tightened in the
 * shared module moves both sets of results together, and a screen that grows its
 * own private copy of a rule shows up as the two disagreeing.
 *
 * Mocked: the callable boundary (`firebase/functions`, routed by name) and
 * `@/lib/functions`; the artwork field is stubbed out (it has its own tests).
 * Everything else, including the wrappers and the error mapping, runs for real.
 */

// The create form renders the whole time-zone list, so a cold first render can pass
// the 5s default when the full suite runs in parallel. Not a behaviour difference.
vi.setConfig({ testTimeout: 20000 });

const callableSpy = vi.fn();
vi.mock("firebase/functions", () => ({
  httpsCallable: (_client: unknown, name: string) => (payload: unknown) => callableSpy(name, payload),
}));
vi.mock("@/lib/functions", () => ({ getFunctionsClient: () => ({}) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/competitions/ArtworkUploadField", () => ({ ArtworkUploadField: () => null }));
vi.mock("./ArtworkUploadField", () => ({ ArtworkUploadField: () => null }));

beforeEach(() => {
  callableSpy.mockReset();
  callableSpy.mockResolvedValue({ data: { ok: true, competitionId: "comp_1" } });
});

const GOOD_START = "2099-12-14T09:00";
const PAST_START = "2020-01-01T09:00";

interface FormUnderTest {
  name: "create" | "edit";
  /** Renders the form, applies a start and a length, and submits. */
  submitWith(start: string, days: string): void;
  /** What was sent to the callable, if anything was. */
  sent(): Record<string, unknown> | undefined;
}

const create: FormUnderTest = {
  name: "create",
  submitWith(start, days) {
    render(<CreateCompetitionForm />);
    fireEvent.change(screen.getByLabelText(/competition name/i), { target: { value: "Winter Warmers" } });
    fireEvent.change(screen.getByLabelText(/^starts/i), { target: { value: start } });
    fireEvent.change(screen.getByLabelText(/duration \(days\)/i), { target: { value: days } });
    fireEvent.click(screen.getByRole("checkbox", { name: VISIBILITY_CONFIRM_LABEL }));
    fireEvent.click(screen.getByRole("button", { name: /create competition/i }));
  },
  sent: () => callableSpy.mock.calls[0]?.[1],
};

const edit: FormUnderTest = {
  name: "edit",
  submitWith(start, days) {
    const competition = normalizeCompetition("comp-1", {
      name: "Winter Warmers",
      status: "scheduled",
      startDate: "2099-12-12",
      startTime: { toMillis: () => Date.parse("2099-12-12T09:00:00Z") },
      durationDays: 7,
      playerCount: 0,
      timeZone: "Europe/London",
    });
    render(<CompetitionEditor competition={competition} onBack={vi.fn()} onChanged={vi.fn()} onDeleted={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Starts"), { target: { value: start } });
    fireEvent.change(screen.getByLabelText("Length (days)"), { target: { value: days } });
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
  },
  sent: () => callableSpy.mock.calls[0]?.[1],
};

// The edit form only checks a field it was changed, so every case changes both
// fields away from the stored 7 days / 12 December start.
const REJECTED: Array<[string, string, string, string]> = [
  ["a start in the past", PAST_START, "8", START_TIME_IN_PAST_MESSAGE],
  ["0 days", GOOD_START, "0", DURATION_OUT_OF_RANGE_MESSAGE],
  ["91 days", GOOD_START, "91", DURATION_OUT_OF_RANGE_MESSAGE],
  ["1.5 days", GOOD_START, "1.5", DURATION_OUT_OF_RANGE_MESSAGE],
  ["a negative length", GOOD_START, "-3", DURATION_OUT_OF_RANGE_MESSAGE],
  ["an empty length", GOOD_START, "", DURATION_OUT_OF_RANGE_MESSAGE],
];

const ACCEPTED: Array<[string, string, string]> = [
  ["1 day", GOOD_START, "1"],
  ["30 days", GOOD_START, "30"],
  ["90 days", GOOD_START, "90"],
];

describe.each([create, edit])("$name form: schedule rules", (form) => {
  it.each(REJECTED)("rejects %s with the shared sentence and sends nothing", async (_label, start, days, message) => {
    form.submitWith(start, days);

    await waitFor(() => expect(screen.getAllByText(message).length).toBeGreaterThan(0));
    expect(form.sent()).toBeUndefined();
  });

  it.each(ACCEPTED)("accepts %s and sends the schedule", async (_label, start, days) => {
    form.submitWith(start, days);

    await waitFor(() => expect(form.sent()).toBeDefined());
    expect(form.sent()).toMatchObject({ durationDays: Number(days) });
    expect(screen.queryByText(START_TIME_IN_PAST_MESSAGE)).not.toBeInTheDocument();
    expect(screen.queryByText(DURATION_OUT_OF_RANGE_MESSAGE)).not.toBeInTheDocument();
  });
});

describe("the one sentence for each rule", () => {
  it("names both limits", () => {
    expect(DURATION_OUT_OF_RANGE_MESSAGE).toBe("A competition can last from 1 to 90 days.");
    expect(START_TIME_IN_PAST_MESSAGE).toBe("Choose a start date and time that isn't in the past.");
  });
});
