import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { CompetitionEditor, SCHEDULE_LOCKED_REASON, buildChanges } from "./CompetitionEditor";
import { DELETE_LOCKED_REASON } from "./DeleteCompetitionSection";
import { normalizeCompetition, type ManagedCompetition } from "@/lib/manageCompetitions";
import { DURATION_OUT_OF_RANGE_MESSAGE, START_TIME_IN_PAST_MESSAGE } from "@/lib/competitionScheduleRules";

/**
 * The edit form and the delete section (WEB-MANAGE-COMPS-1).
 *
 * Mocked, and why:
 *  - `firebase/functions`'s `httpsCallable`: THE callable boundary. The engine
 *    branch is not deployed, so every test drives each outcome from here. The
 *    two wrappers (`updateCompetitionDetails`, `deleteCompetition`), the error
 *    mapping and all the component state run for real.
 *  - `@/lib/functions`: stubbed only to skip the real Firebase app init.
 *  - `ArtworkUploadField`: replaced by a stub with Upload / Remove buttons that
 *    call `onChange` exactly as the real one does. The crop-and-upload pipeline
 *    has its own tests (`ArtworkUploadField.test.tsx`); what is pinned here is
 *    how the editor treats a replaced or removed picture.
 */

const callableSpy = vi.fn();
vi.mock("firebase/functions", () => ({
  httpsCallable: (_client: unknown, name: string) => (payload: unknown) => callableSpy(name, payload),
}));
vi.mock("@/lib/functions", () => ({ getFunctionsClient: () => ({}) }));

vi.mock("@/components/competitions/ArtworkUploadField", () => ({
  ArtworkUploadField: ({
    label,
    value,
    onChange,
  }: {
    label: string;
    value: string | null;
    onChange: (url: string | null) => void;
  }) => (
    <div data-testid={`art-${label}`}>
      <span>{label}</span>
      <span data-testid={`art-value-${label}`}>{value ?? "none"}</span>
      <button type="button" onClick={() => onChange(`https://img.example/new-${label}.png`)}>
        Upload {label}
      </button>
      <button type="button" onClick={() => onChange(null)}>
        Remove {label}
      </button>
    </div>
  ),
}));

const ts = (iso: string) => ({ toMillis: () => Date.parse(iso) });

function scheduled(overrides: Record<string, unknown> = {}): ManagedCompetition {
  return normalizeCompetition("comp-1", {
    name: "Winter Warmers",
    description: "Keep warm.",
    imageUrl: "https://img.example/logo.png",
    backgroundImageUrl: "https://img.example/banner.png",
    status: "scheduled",
    startDate: "2099-12-12",
    startTime: ts("2099-12-12T09:00:00Z"),
    durationDays: 7,
    playerCount: 3,
    timeZone: "Europe/London",
    ...overrides,
  });
}

function started(overrides: Record<string, unknown> = {}): ManagedCompetition {
  return normalizeCompetition("comp-2", {
    name: "Autumn Trek",
    description: "Leaves.",
    status: "active",
    startDate: "2026-10-01",
    startTime: ts("2026-10-01T09:00:00Z"),
    durationDays: 30,
    playerCount: 12,
    timeZone: "Europe/London",
    ...overrides,
  });
}

function fnError(code: string, reason?: string, extra: Record<string, unknown> = {}) {
  return { code: `functions/${code}`, message: "engine says no", details: reason ? { reason, ...extra } : undefined };
}

const onBack = vi.fn();
const onChanged = vi.fn();
const onDeleted = vi.fn();

function renderEditor(competition: ManagedCompetition) {
  return render(<CompetitionEditor competition={competition} onBack={onBack} onChanged={onChanged} onDeleted={onDeleted} />);
}

function save() {
  fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
}

function describedBy(input: HTMLElement): string {
  const ids = (input.getAttribute("aria-describedby") ?? "").split(" ").filter(Boolean);
  return ids.map((id) => document.getElementById(id)?.textContent ?? "").join(" ");
}

beforeEach(() => {
  callableSpy.mockReset();
  onBack.mockReset();
  onChanged.mockReset();
  onDeleted.mockReset();
  callableSpy.mockResolvedValue({ data: { ok: true } });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("edit form: pre-filled and only changed fields are sent", () => {
  it("opens with the stored values, in the competition's own time zone", () => {
    renderEditor(scheduled());
    expect(screen.getByLabelText("Competition name")).toHaveValue("Winter Warmers");
    expect(screen.getByLabelText("Description")).toHaveValue("Keep warm.");
    expect(screen.getByLabelText("Starts")).toHaveValue("2099-12-12T09:00");
    expect(screen.getByLabelText("Length (days)")).toHaveValue(7);
  });

  it("saving with nothing changed sends nothing and says so", async () => {
    renderEditor(scheduled());
    save();
    expect(await screen.findByText(/nothing to save yet/i)).toBeInTheDocument();
    expect(callableSpy).not.toHaveBeenCalled();
  });

  it("a name change sends the id and the name and nothing else", async () => {
    renderEditor(scheduled());
    fireEvent.change(screen.getByLabelText("Competition name"), { target: { value: "  Winter Wonders " } });
    save();
    await screen.findByText("Saved.");
    expect(callableSpy).toHaveBeenCalledTimes(1);
    expect(callableSpy).toHaveBeenCalledWith("updateCompetitionDetails", {
      competitionId: "comp-1",
      name: "Winter Wonders",
    });
    expect(onChanged).toHaveBeenCalled();
  });

  it("a description change sends only the description, and clearing it sends an empty string", async () => {
    renderEditor(scheduled());
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "" } });
    save();
    await screen.findByText("Saved.");
    expect(callableSpy).toHaveBeenCalledWith("updateCompetitionDetails", { competitionId: "comp-1", description: "" });
  });

  it("clearing the description sends description: \"\" (not omitted, not null), including from whitespace only", async () => {
    renderEditor(scheduled());
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "   " } });
    save();
    await screen.findByText("Saved.");
    const [, payload] = callableSpy.mock.calls[0];
    expect(payload).toEqual({ competitionId: "comp-1", description: "" });
    expect(payload.description).toBe("");
    expect(payload).toHaveProperty("description");
  });

  it("replacing the competition image sends the new URL only", async () => {
    renderEditor(scheduled());
    fireEvent.click(screen.getByRole("button", { name: "Upload Competition image" }));
    save();
    await screen.findByText("Saved.");
    expect(callableSpy).toHaveBeenCalledWith("updateCompetitionDetails", {
      competitionId: "comp-1",
      imageUrl: "https://img.example/new-Competition image.png",
    });
  });

  it("removing a picture sends null for that picture only", async () => {
    renderEditor(scheduled());
    fireEvent.click(screen.getByRole("button", { name: "Remove Background image" }));
    save();
    await screen.findByText("Saved.");
    const [, payload] = callableSpy.mock.calls[0];
    expect(payload).toEqual({ competitionId: "comp-1", backgroundImageUrl: null });
    expect(Object.keys(payload)).not.toContain("imageUrl");
  });

  it("before the start, a changed start time and length are sent (start as the zone's instant)", async () => {
    renderEditor(scheduled());
    fireEvent.change(screen.getByLabelText("Starts"), { target: { value: "2099-12-13T10:30" } });
    fireEvent.change(screen.getByLabelText("Length (days)"), { target: { value: "10" } });
    save();
    await screen.findByText("Saved.");
    // December in Europe/London is UTC.
    expect(callableSpy).toHaveBeenCalledWith("updateCompetitionDetails", {
      competitionId: "comp-1",
      startTime: "2099-12-13T10:30:00.000Z",
      durationDays: 10,
    });
  });

  it("a second save sends only what changed after the first", async () => {
    renderEditor(scheduled());
    fireEvent.change(screen.getByLabelText("Competition name"), { target: { value: "One" } });
    save();
    await screen.findByText("Saved.");
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "Two" } });
    save();
    await waitFor(() => expect(callableSpy).toHaveBeenCalledTimes(2));
    expect(callableSpy.mock.calls[1][1]).toEqual({ competitionId: "comp-1", description: "Two" });
  });

  it("buildChanges: unchanged values produce no input at all", () => {
    const c = scheduled();
    const values = {
      name: "Winter Warmers",
      description: "Keep warm.",
      imageUrl: c.imageUrl,
      backgroundImageUrl: c.backgroundImageUrl,
      startValue: "2099-12-12T09:00",
      durationValue: "7",
    };
    const result = buildChanges({
      competitionId: "comp-1",
      baseline: values,
      current: { ...values },
      scheduleLocked: false,
      timeZone: "Europe/London",
      now: new Date(),
    });
    expect(result.input).toBeNull();
    expect(result.errors).toEqual({});
  });
});

describe("buildChanges: the schedule lock", () => {
  const base = {
    name: "N",
    description: "",
    imageUrl: null,
    backgroundImageUrl: null,
    startValue: "2099-12-12T09:00",
    durationValue: "7",
  };
  const changedSchedule = { ...base, startValue: "2099-12-20T09:00", durationValue: "20" };

  it("locked: a changed start and length are never sent, whatever the form holds", () => {
    const result = buildChanges({
      competitionId: "c",
      baseline: base,
      current: changedSchedule,
      scheduleLocked: true,
      timeZone: "Europe/London",
      now: new Date(),
    });
    expect(result.input).toBeNull();
    expect(result.errors).toEqual({});
  });

  it("locked: other changed fields are still sent, without the schedule", () => {
    const result = buildChanges({
      competitionId: "c",
      baseline: base,
      current: { ...changedSchedule, name: "New" },
      scheduleLocked: true,
      timeZone: "Europe/London",
      now: new Date(),
    });
    expect(result.input).toEqual({ competitionId: "c", name: "New" });
  });

  it("unlocked: the same change is sent", () => {
    const result = buildChanges({
      competitionId: "c",
      baseline: base,
      current: changedSchedule,
      scheduleLocked: false,
      timeZone: "Europe/London",
      now: new Date(),
    });
    expect(result.input).toMatchObject({ competitionId: "c", durationDays: 20 });
    expect(result.input?.startTime?.toISOString()).toBe("2099-12-20T09:00:00.000Z");
  });
});

describe("the start passes while the form is open", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  // Fake only Date, so waitFor/findBy keep their real timers.
  function openBeforeStartThenLetItPass({ alsoRename = false } = {}) {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2099-12-01T09:00:00Z"));
    renderEditor(scheduled()); // starts 2099-12-12T09:00Z
    expect(screen.getByLabelText("Starts")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Starts"), { target: { value: "2099-12-20T10:00" } });
    fireEvent.change(screen.getByLabelText("Length (days)"), { target: { value: "14" } });
    if (alsoRename) {
      fireEvent.change(screen.getByLabelText("Competition name"), { target: { value: "Winter Wonders" } });
    }
    // The original start (12 Dec) passes. Nothing re-renders the form after
    // this, so the render-time "not started" is stale when Save is clicked.
    vi.setSystemTime(new Date("2099-12-13T09:00:00Z"));
  }

  it("a save with other changes sends no startTime or durationDays, and says the schedule was left alone", async () => {
    openBeforeStartThenLetItPass({ alsoRename: true });
    save();
    await screen.findByText("Saved.");

    expect(callableSpy).toHaveBeenCalledTimes(1);
    expect(callableSpy.mock.calls[0][1]).toEqual({ competitionId: "comp-1", name: "Winter Wonders" });
    expect(await screen.findByRole("alert")).toHaveTextContent(SCHEDULE_LOCKED_REASON);
    // The edited schedule is gone from the form; the read-only block shows instead.
    expect(screen.queryByLabelText("Starts")).not.toBeInTheDocument();
    expect(screen.getByTestId("schedule-locked")).toBeInTheDocument();
  });

  it("a save that only had a schedule change sends nothing and explains why", async () => {
    openBeforeStartThenLetItPass();
    save();
    expect(await screen.findByText(new RegExp(`${SCHEDULE_LOCKED_REASON.slice(0, 30)}.*Nothing was saved`))).toBeInTheDocument();
    expect(callableSpy).not.toHaveBeenCalled();
  });
});

describe("edit form: checks before anything is sent", () => {
  it("rejects an empty name, a start time in the past, and a length outside 1 to 90", async () => {
    renderEditor(scheduled());
    fireEvent.change(screen.getByLabelText("Competition name"), { target: { value: "   " } });
    fireEvent.change(screen.getByLabelText("Starts"), { target: { value: "2020-01-01T09:00" } });
    fireEvent.change(screen.getByLabelText("Length (days)"), { target: { value: "91" } });
    save();

    expect(describedBy(await screen.findByLabelText("Competition name"))).toContain("Give the competition a name.");
    expect(describedBy(screen.getByLabelText("Starts"))).toContain(START_TIME_IN_PAST_MESSAGE);
    expect(describedBy(screen.getByLabelText("Length (days)"))).toContain(DURATION_OUT_OF_RANGE_MESSAGE);
    expect(callableSpy).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Length (days)"), { target: { value: "0" } });
    save();
    expect(describedBy(screen.getByLabelText("Length (days)"))).toContain(DURATION_OUT_OF_RANGE_MESSAGE);
    expect(callableSpy).not.toHaveBeenCalled();
  });
});

describe("edit form: engine refusals in plain words, next to the right field", () => {
  it("a blocked name appears next to the name, not the description", async () => {
    callableSpy.mockRejectedValue(fnError("invalid-argument", "name-not-allowed", { field: "name" }));
    renderEditor(scheduled());
    fireEvent.change(screen.getByLabelText("Competition name"), { target: { value: "Bad" } });
    save();
    await waitFor(() => expect(describedBy(screen.getByLabelText("Competition name"))).toContain("That name isn't allowed"));
    expect(describedBy(screen.getByLabelText("Description"))).not.toContain("isn't allowed");
    expect(screen.getByLabelText("Description")).not.toHaveAttribute("aria-invalid", "true");
    expect(screen.queryByText("engine says no")).not.toBeInTheDocument();
  });

  it("a blocked description appears next to the description", async () => {
    callableSpy.mockRejectedValue(fnError("invalid-argument", "name-not-allowed", { field: "description" }));
    renderEditor(scheduled());
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "Bad" } });
    save();
    await waitFor(() =>
      expect(describedBy(screen.getByLabelText("Description"))).toContain("That description isn't allowed"),
    );
    expect(describedBy(screen.getByLabelText("Competition name"))).not.toContain("isn't allowed");
  });

  it("an engine start-time refusal appears next to the start field", async () => {
    callableSpy.mockRejectedValue({ ...fnError("invalid-argument"), message: "startTime must be in the future" });
    renderEditor(scheduled());
    fireEvent.change(screen.getByLabelText("Starts"), { target: { value: "2099-12-14T09:00" } });
    save();
    await waitFor(() => expect(describedBy(screen.getByLabelText("Starts"))).toContain(START_TIME_IN_PAST_MESSAGE));
  });

  it("not-authorized, not-found and hidden each get their own plain sentence, with no raw codes", async () => {
    const cases: Array<[unknown, RegExp]> = [
      [fnError("permission-denied", "not-authorized"), /isn't allowed to do that/],
      [fnError("not-found"), /no longer exists/],
      [fnError("failed-precondition", "unavailable"), /has been hidden/],
      [fnError("failed-precondition", "members-overlap"), /^Some members are in another competition at those dates\. Your changes weren't saved\. Pick a start date and length that don't clash\.$/],
      [new Error("boom"), /couldn't save those changes/],
    ];
    for (const [error, expected] of cases) {
      callableSpy.mockReset();
      callableSpy.mockRejectedValue(error);
      const { unmount } = renderEditor(scheduled());
      fireEvent.change(screen.getByLabelText("Competition name"), { target: { value: "Changed" } });
      save();
      const banner = await screen.findByRole("alert");
      expect(banner).toHaveTextContent(expected);
      expect(banner.textContent).not.toMatch(/functions\/|not-authorized|permission-denied|members-overlap|engine says no/);
      unmount();
    }
  });
});

describe("start date and length only before the start", () => {
  it("a started competition shows them read-only with the reason, and no inputs", () => {
    renderEditor(started());
    const locked = screen.getByTestId("schedule-locked");
    expect(locked).toHaveTextContent("1 Oct 2026, 10:00 (Europe/London)");
    expect(locked).toHaveTextContent("30 days");
    expect(locked).toHaveTextContent(SCHEDULE_LOCKED_REASON);
    expect(screen.queryByLabelText("Starts")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Length (days)")).not.toBeInTheDocument();
  });

  it("a competition whose start has passed is locked even if its status still says scheduled (status lags)", () => {
    renderEditor(scheduled({ status: "scheduled", startDate: "2020-01-01", startTime: ts("2020-01-01T09:00:00Z") }));
    expect(screen.getByTestId("schedule-locked")).toBeInTheDocument();
    expect(screen.queryByLabelText("Starts")).not.toBeInTheDocument();
  });

  it.each(["finalising", "finished"])("%s is locked too", (status) => {
    renderEditor(started({ status }));
    expect(screen.getByTestId("schedule-locked")).toBeInTheDocument();
  });

  it("a name change on a started competition sends no schedule field", async () => {
    renderEditor(started());
    fireEvent.change(screen.getByLabelText("Competition name"), { target: { value: "Autumn Trek 2" } });
    save();
    await screen.findByText("Saved.");
    expect(callableSpy.mock.calls[0][1]).toEqual({ competitionId: "comp-2", name: "Autumn Trek 2" });
  });

  it("an unstarted competition shows the inputs and no lock", () => {
    renderEditor(scheduled());
    expect(screen.queryByTestId("schedule-locked")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Starts")).toBeInTheDocument();
  });

  it("if the engine says already-started, the schedule locks, edits revert, the list refreshes and the message says nothing was saved", async () => {
    callableSpy.mockRejectedValue(fnError("failed-precondition", "already-started"));
    renderEditor(scheduled());
    fireEvent.change(screen.getByLabelText("Length (days)"), { target: { value: "20" } });
    save();

    expect(await screen.findByRole("alert")).toHaveTextContent("already started");
    expect(screen.getByRole("alert")).toHaveTextContent("weren't saved");
    expect(screen.getByTestId("schedule-locked")).toHaveTextContent("7 days");
    expect(screen.queryByLabelText("Length (days)")).not.toBeInTheDocument();
    expect(onChanged).toHaveBeenCalled();
    // Delete is withdrawn at the same time.
    expect(screen.queryByRole("button", { name: /delete competition/i })).not.toBeInTheDocument();
    expect(screen.getByTestId("delete-locked")).toBeInTheDocument();
  });
});

describe("delete before the start", () => {
  it("asks first: names the competition, says it can't be undone, says members will be removed, and sends nothing yet", () => {
    renderEditor(scheduled({ playerCount: 3 }));
    fireEvent.click(screen.getByRole("button", { name: /delete competition/i }));

    const dialog = screen.getByRole("alertdialog");
    expect(dialog).toHaveTextContent("Delete “Winter Warmers”?");
    expect(dialog).toHaveTextContent("This can't be undone.");
    expect(dialog).toHaveTextContent("3 members have joined and will be removed from it.");
    expect(callableSpy).not.toHaveBeenCalled();
  });

  it("Keep it closes the confirmation without sending anything", () => {
    renderEditor(scheduled());
    fireEvent.click(screen.getByRole("button", { name: /delete competition/i }));
    fireEvent.click(screen.getByRole("button", { name: "Keep it" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(callableSpy).not.toHaveBeenCalled();
    expect(onDeleted).not.toHaveBeenCalled();
  });

  it("with no members yet it still warns that anyone who joined will be removed", () => {
    renderEditor(scheduled({ playerCount: 0 }));
    fireEvent.click(screen.getByRole("button", { name: /delete competition/i }));
    expect(screen.getByRole("alertdialog")).toHaveTextContent("Anyone who has joined will be removed from it.");
  });

  it("confirming sends deleteCompetition with the id, then reports it deleted", async () => {
    callableSpy.mockResolvedValue({ data: { deleted: true } });
    renderEditor(scheduled());
    fireEvent.click(screen.getByRole("button", { name: /delete competition/i }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete it" }));

    await waitFor(() => expect(onDeleted).toHaveBeenCalledWith("Winter Warmers"));
    expect(callableSpy).toHaveBeenCalledTimes(1);
    expect(callableSpy).toHaveBeenCalledWith("deleteCompetition", { competitionId: "comp-1" });
  });

  it("a reply that is not deleted: true is a failure, never a silent success", async () => {
    callableSpy.mockResolvedValue({ data: {} });
    renderEditor(scheduled());
    fireEvent.click(screen.getByRole("button", { name: /delete competition/i }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete it" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("couldn't delete");
    expect(onDeleted).not.toHaveBeenCalled();
  });

  it("a started competition shows no delete button, only the reason", () => {
    renderEditor(started());
    expect(screen.queryByRole("button", { name: /delete competition/i })).not.toBeInTheDocument();
    expect(screen.getByTestId("delete-locked")).toHaveTextContent(DELETE_LOCKED_REASON);
  });

  it("already-started from the engine: explains, locks delete, and refreshes the list", async () => {
    callableSpy.mockRejectedValue(fnError("failed-precondition", "already-started"));
    renderEditor(scheduled());
    fireEvent.click(screen.getByRole("button", { name: /delete competition/i }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete it" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("already started, so it can't be deleted");
    expect(onChanged).toHaveBeenCalled();
    expect(onDeleted).not.toHaveBeenCalled();
    expect(screen.getByTestId("delete-locked")).toHaveTextContent(DELETE_LOCKED_REASON);
    expect(screen.queryByRole("button", { name: /delete competition/i })).not.toBeInTheDocument();
    // The schedule locks with it.
    expect(screen.getByTestId("schedule-locked")).toBeInTheDocument();
  });

  it("has-challenges from the engine: says it can't be deleted, never suggests retrying", async () => {
    callableSpy.mockRejectedValue(fnError("failed-precondition", "has-challenges"));
    renderEditor(scheduled());
    fireEvent.click(screen.getByRole("button", { name: /delete competition/i }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete it" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("This competition has challenges in progress, so it can't be deleted.");
    expect(alert.textContent).not.toMatch(/try again|has-challenges|functions\//i);
    expect(onDeleted).not.toHaveBeenCalled();
  });

  it("not-found from the engine refreshes the list", async () => {
    callableSpy.mockRejectedValue(fnError("not-found"));
    renderEditor(scheduled());
    fireEvent.click(screen.getByRole("button", { name: /delete competition/i }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete it" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("no longer exists");
    expect(onChanged).toHaveBeenCalled();
  });

  it("not-authorized shows its own sentence", async () => {
    callableSpy.mockRejectedValue(fnError("permission-denied", "not-authorized"));
    renderEditor(scheduled());
    fireEvent.click(screen.getByRole("button", { name: /delete competition/i }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete it" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("isn't allowed to do that");
  });
});
