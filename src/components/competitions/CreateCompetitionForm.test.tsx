import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { CreateCompetitionForm } from "./CreateCompetitionForm";
import { DURATION_OUT_OF_RANGE_MESSAGE, START_TIME_IN_PAST_MESSAGE } from "@/lib/competitionScheduleRules";
import { ENGINE_INVALID_ARGUMENT_FALLBACK_MESSAGE } from "@/lib/createCompetitionErrors";
import {
  VISIBILITY_CONFIRM_LABEL,
  VISIBILITY_CONFIRM_REQUIRED_MESSAGE,
  VISIBILITY_NOTICE_EVERYONE,
} from "@/lib/createCompetitionVisibility";

/**
 * Pins the THREE `createCompetition` wrapper outcomes named in ticket
 * W1-TESTS — success, permission-denied ("not authorised to create
 * competitions"), and a generic/unrecognised failure — by asserting what
 * `CreateCompetitionForm` actually puts on screen, never by asserting on
 * the resolved `CreateCompetitionOutcome` value directly. Per the ticket:
 * "a wrapper that resolves correctly while the UI shows nothing is the bug
 * worth catching" — so every mock below is at the same boundary a real
 * deploy would cross (the Cloud Functions callable itself), and
 * `src/lib/createCompetition.ts` + `src/lib/createCompetitionErrors.ts` run
 * for REAL, unmocked, in every test here.
 *
 * Two mocks, deliberately drawn at different boundaries for different
 * reasons:
 *
 * 1. `firebase/functions`'s `httpsCallable` — THE callable boundary itself
 *    (fact #6 in the ticket: nothing is deployed, so a test that needs a
 *    network can't run today). Configured per-test via
 *    `mockCallable.mockResolvedValueOnce` / `mockRejectedValueOnce` to drive
 *    each of the three outcomes through the real wrapper code.
 * 2. `@/lib/functions`'s `getFunctionsClient` — stubbed to a dummy object
 *    ONLY to avoid the real `getFirebaseApp()`/`getAppCheckClient()`
 *    initialisation path (which would need real `.env.local` values and can
 *    touch `window`-dependent App Check/reCAPTCHA setup). `httpsCallable` in
 *    this test never looks at its first argument beyond identity, so
 *    swapping it for `{}` does not change what's being pinned.
 */

const mockCallable = vi.fn();

// The create form renders the whole time-zone list, so a cold first render can pass
// the 5s default when the full suite runs in parallel. Not a behaviour difference.
vi.setConfig({ testTimeout: 20000 });

vi.mock("firebase/functions", () => ({
  httpsCallable: () => mockCallable,
}));

vi.mock("@/lib/functions", () => ({
  getFunctionsClient: () => ({}),
}));

const pushMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
}));

function fillRequiredFields() {
  fireEvent.change(screen.getByLabelText(/competition name/i), {
    target: { value: "Marketing team step-off" },
  });
  fireEvent.change(screen.getByLabelText(/^starts/i), {
    target: { value: "2027-06-01T09:00" },
  });
  // Duration (7) and time zone (browser default) already have valid values.
  tickConfirm();
}

function getConfirmCheckbox() {
  return screen.getByRole("checkbox", { name: VISIBILITY_CONFIRM_LABEL });
}

function tickConfirm() {
  fireEvent.click(getConfirmCheckbox());
}

function setStart(value: string) {
  fireEvent.change(screen.getByLabelText(/^starts/i), { target: { value } });
}

function setTimeZone(zone: string) {
  fireEvent.change(screen.getByLabelText(/time zone/i), { target: { value: zone } });
}

function clickCreate() {
  fireEvent.click(screen.getByRole("button", { name: /create competition/i }));
}

beforeEach(() => {
  mockCallable.mockReset();
  pushMock.mockReset();
});

describe("CreateCompetitionForm — createCompetition wrapper outcomes shown to the user", () => {
  it("success: navigates to /dashboard and shows no error banner", async () => {
    mockCallable.mockResolvedValueOnce({ data: { competitionId: "comp_123" } });
    render(<CreateCompetitionForm />);

    fillRequiredFields();
    fireEvent.click(screen.getByRole("button", { name: /create competition/i }));

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith("/dashboard"));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("permission-denied (not-authorized-to-create-competitions): shows the permission refusal copy, not a generic error", async () => {
    mockCallable.mockRejectedValueOnce({
      code: "functions/permission-denied",
      message: "not authorized",
      details: { reason: "not-authorized-to-create-competitions" },
    });
    render(<CreateCompetitionForm />);

    fillRequiredFields();
    fireEvent.click(screen.getByRole("button", { name: /create competition/i }));

    const banner = await screen.findByRole("alert");
    expect(banner).toHaveTextContent(
      "You don't have permission to create competitions. If you think this is wrong, email hello@ileadit.co.uk.",
    );
    expect(pushMock).not.toHaveBeenCalled();
  });

  it("generic failure (not a FunctionsError at all): shows the generic fallback copy, distinct from the permission message", async () => {
    mockCallable.mockRejectedValueOnce(new Error("network exploded"));
    render(<CreateCompetitionForm />);

    fillRequiredFields();
    fireEvent.click(screen.getByRole("button", { name: /create competition/i }));

    const banner = await screen.findByRole("alert");
    expect(banner).toHaveTextContent(
      "We couldn't create that competition. Please try again, or email hello@ileadit.co.uk if it keeps happening.",
    );
    expect(banner).not.toHaveTextContent("You don't have permission");
    expect(pushMock).not.toHaveBeenCalled();
  });

  it("WEB-4 item 1: the disabled 'Creating…' submit button uses the named cta-disabled tokens, not opacity", async () => {
    let resolveSubmit: (v: { data: { competitionId: string } }) => void = () => {};
    mockCallable.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveSubmit = resolve;
      }),
    );
    render(<CreateCompetitionForm />);

    fillRequiredFields();
    fireEvent.click(screen.getByRole("button", { name: /create competition/i }));

    const submittingButton = await screen.findByRole("button", { name: /creating/i });
    expect(submittingButton).toBeDisabled();
    expect(submittingButton.className).toContain("disabled:bg-cta-disabled");
    expect(submittingButton.className).toContain("disabled:text-cta-disabled-foreground");
    expect(submittingButton.className).not.toContain("opacity-60");

    resolveSubmit({ data: { competitionId: "comp_123" } });
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith("/dashboard"));
  });
});

describe("CreateCompetitionForm — sponsor name (WEB-SPONSOR-NAME)", () => {
  function setSponsor(value: string) {
    fireEvent.change(screen.getByLabelText(/sponsor name/i), { target: { value } });
  }
  function submit() {
    fireEvent.click(screen.getByRole("button", { name: /create competition/i }));
  }

  it("sends sponsorName trimmed", async () => {
    mockCallable.mockResolvedValueOnce({ data: { competitionId: "comp_123" } });
    render(<CreateCompetitionForm />);

    fillRequiredFields();
    setSponsor("   Acme Ltd  ");
    submit();

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith("/dashboard"));
    expect(mockCallable).toHaveBeenCalledTimes(1);
    expect(mockCallable.mock.calls[0][0]).toMatchObject({ sponsorName: "Acme Ltd" });
  });

  it("omits sponsorName entirely when the field is empty", async () => {
    mockCallable.mockResolvedValueOnce({ data: { competitionId: "comp_123" } });
    render(<CreateCompetitionForm />);

    fillRequiredFields();
    submit();

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith("/dashboard"));
    expect(mockCallable.mock.calls[0][0]).not.toHaveProperty("sponsorName");
  });

  it("omits sponsorName entirely when the field is only whitespace", async () => {
    mockCallable.mockResolvedValueOnce({ data: { competitionId: "comp_123" } });
    render(<CreateCompetitionForm />);

    fillRequiredFields();
    setSponsor("    ");
    submit();

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith("/dashboard"));
    expect(mockCallable.mock.calls[0][0]).not.toHaveProperty("sponsorName");
  });

  it("rejects 41 characters: shows an error and never calls the callable", async () => {
    render(<CreateCompetitionForm />);

    fillRequiredFields();
    setSponsor("x".repeat(41));
    expect(screen.getByText("41/40")).toBeInTheDocument();
    submit();

    expect(await screen.findByText(/40 characters or fewer/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/sponsor name/i)).toHaveAttribute("aria-invalid", "true");
    expect(mockCallable).not.toHaveBeenCalled();
    expect(pushMock).not.toHaveBeenCalled();
  });

  it("accepts exactly 40 characters (boundary)", async () => {
    mockCallable.mockResolvedValueOnce({ data: { competitionId: "comp_123" } });
    render(<CreateCompetitionForm />);

    fillRequiredFields();
    setSponsor("x".repeat(40));
    submit();

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith("/dashboard"));
    expect(mockCallable.mock.calls[0][0]).toMatchObject({ sponsorName: "x".repeat(40) });
  });

  it("counts the trimmed length, so padding does not push a 40-char name over", async () => {
    mockCallable.mockResolvedValueOnce({ data: { competitionId: "comp_123" } });
    render(<CreateCompetitionForm />);

    fillRequiredFields();
    setSponsor(`  ${"x".repeat(40)}  `);
    expect(screen.getByText("40/40")).toBeInTheDocument();
    submit();

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith("/dashboard"));
  });

  it("rejects control characters", async () => {
    render(<CreateCompetitionForm />);

    fillRequiredFields();
    setSponsor("AcmeLtd");
    submit();

    expect(await screen.findByText(/plain text only/i)).toBeInTheDocument();
    expect(mockCallable).not.toHaveBeenCalled();
  });

  it("renders the sponsor help text", () => {
    render(<CreateCompetitionForm />);
    expect(
      screen.getByText("Shown in the app as 'Sponsored by …'. Leave blank if there's no sponsor."),
    ).toBeInTheDocument();
  });
});

describe("CreateCompetitionForm — image upload guidance (WEB-SPONSOR-NAME)", () => {
  it("renders the banner guidance verbatim", () => {
    render(<CreateCompetitionForm />);
    expect(
      screen.getByText(
        "Banner: 2400 × 800 px (3:1). Keep logos and text inside the centre area, away from the bottom-left corner, where the round logo sits. Don't put text in the image; the app shows the name and prize.",
      ),
    ).toBeInTheDocument();
  });

  it("renders the logo guidance verbatim", () => {
    render(<CreateCompetitionForm />);
    expect(
      screen.getByText(
        "Logo: square, at least 512 × 512 px. It fills the round badge in the app, so the corners are trimmed; keep anything important near the middle.",
      ),
    ).toBeInTheDocument();
  });
});

describe("CreateCompetitionForm — visibility notice and confirm step (WEB-CREATE-GUARD, WEB-H5)", () => {
  function typeNameAndStart() {
    fireEvent.change(screen.getByLabelText(/competition name/i), {
      target: { value: "Marketing team step-off" },
    });
    setStart("2027-06-01T09:00");
  }

  it("shows the notice as plain visible text (not a tooltip), above the submit button", () => {
    render(<CreateCompetitionForm />);

    const notice = screen.getByText(VISIBILITY_NOTICE_EVERYONE);
    expect(notice.tagName).toBe("P");
    expect(notice).not.toHaveAttribute("title");
    const button = screen.getByRole("button", { name: /create competition/i });
    expect(notice.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("the confirmation starts unticked, and never uses window.confirm", async () => {
    const confirmSpy = vi.spyOn(window, "confirm");
    mockCallable.mockResolvedValueOnce({ data: { competitionId: "comp_123" } });
    render(<CreateCompetitionForm />);
    expect((getConfirmCheckbox() as HTMLInputElement).checked).toBe(false);

    fillRequiredFields();
    clickCreate();

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith("/dashboard"));
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  it("the submit button is disabled until the confirmation is ticked, and un-ticking disables it again", () => {
    render(<CreateCompetitionForm />);
    typeNameAndStart();

    const button = screen.getByRole("button", { name: /create competition/i });
    expect(button).toBeDisabled();
    tickConfirm();
    expect(button).toBeEnabled();
    tickConfirm();
    expect(button).toBeDisabled();
  });

  it("a raw form submit that bypasses the disabled button still refuses, announces why, and never calls the callable", () => {
    render(<CreateCompetitionForm />);
    typeNameAndStart();

    const form = document.querySelector("form");
    if (!form) throw new Error("form not found");
    fireEvent.submit(form);

    expect(screen.getByRole("alert")).toHaveTextContent(VISIBILITY_CONFIRM_REQUIRED_MESSAGE);
    expect(mockCallable).not.toHaveBeenCalled();
  });

  it("ticking the confirmation clears its error message", () => {
    render(<CreateCompetitionForm />);
    typeNameAndStart();
    const form = document.querySelector("form");
    if (!form) throw new Error("form not found");
    fireEvent.submit(form);
    expect(screen.getByText(VISIBILITY_CONFIRM_REQUIRED_MESSAGE)).toBeInTheDocument();

    tickConfirm();
    expect(screen.queryByText(VISIBILITY_CONFIRM_REQUIRED_MESSAGE)).not.toBeInTheDocument();
  });

  it("the payload is unchanged by the confirm step: no visibility or confirmation field is sent", async () => {
    mockCallable.mockResolvedValueOnce({ data: { competitionId: "comp_123" } });
    render(<CreateCompetitionForm />);

    fillRequiredFields();
    clickCreate();

    await waitFor(() => expect(mockCallable).toHaveBeenCalledTimes(1));
    const body = mockCallable.mock.calls[0][0] as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(["durationDays", "name", "startTime", "timeZone"]);
  });
});

describe("CreateCompetitionForm — start time is judged in the competition's own zone, and re-checked at submit", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-01-01T00:00:00.000Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  function typeName() {
    fireEvent.change(screen.getByLabelText(/competition name/i), {
      target: { value: "Marketing team step-off" },
    });
  }

  it("EAST of UTC: a value that reads as future if taken as UTC but is past in Pacific/Auckland is refused", () => {
    render(<CreateCompetitionForm />);
    typeName();
    setTimeZone("Pacific/Auckland");
    // As UTC this is 10:00Z, after "now". In Auckland (UTC+13) it is 21:00Z the day before.
    setStart("2027-01-01T10:00");
    tickConfirm();
    clickCreate();

    expect(screen.getByText(START_TIME_IN_PAST_MESSAGE)).toBeInTheDocument();
    expect(mockCallable).not.toHaveBeenCalled();
  });

  it("WEST of UTC: a value that reads as past if taken as UTC but is future in America/Los_Angeles is accepted", async () => {
    mockCallable.mockResolvedValueOnce({ data: { competitionId: "comp_123" } });
    render(<CreateCompetitionForm />);
    typeName();
    setTimeZone("America/Los_Angeles");
    // As UTC this is 20:00Z the day before "now". In Los Angeles (UTC-8) it is 04:00Z, after "now".
    setStart("2026-12-31T20:00");
    tickConfirm();
    clickCreate();

    await vi.advanceTimersByTimeAsync(0);
    expect(pushMock).toHaveBeenCalledWith("/dashboard");
    expect(screen.queryByText(START_TIME_IN_PAST_MESSAGE)).not.toBeInTheDocument();
  });

  it("re-checks at submit: a start that was valid when typed is refused once the clock has passed it", () => {
    render(<CreateCompetitionForm />);
    typeName();
    setTimeZone("Europe/London"); // GMT in January, so wall clock equals UTC.
    setStart("2027-01-01T01:00");
    tickConfirm();

    vi.setSystemTime(new Date("2027-01-01T02:00:00.000Z"));
    clickCreate();

    expect(screen.getByText(START_TIME_IN_PAST_MESSAGE)).toBeInTheDocument();
    expect(mockCallable).not.toHaveBeenCalled();
  });
});

describe("CreateCompetitionForm — engine invalid-argument refusals never show raw Firebase text", () => {
  it("a bare invalid-argument falls back to the neutral sentence", async () => {
    mockCallable.mockRejectedValueOnce({ code: "functions/invalid-argument", message: "Invalid request." });
    render(<CreateCompetitionForm />);
    fillRequiredFields();
    clickCreate();

    const banner = await screen.findByRole("alert");
    expect(banner).toHaveTextContent(ENGINE_INVALID_ARGUMENT_FALLBACK_MESSAGE);
    expect(banner).not.toHaveTextContent("functions/invalid-argument");
    expect(pushMock).not.toHaveBeenCalled();
  });

  it("a start-time refusal shows the same sentence as the form's own check", async () => {
    mockCallable.mockRejectedValueOnce({
      code: "functions/invalid-argument",
      message: "startTime must not be in the past",
      details: { reason: "start-time-in-past" },
    });
    render(<CreateCompetitionForm />);
    fillRequiredFields();
    clickCreate();

    const banner = await screen.findByRole("alert");
    expect(banner).toHaveTextContent(START_TIME_IN_PAST_MESSAGE);
    expect(banner).not.toHaveTextContent("functions/invalid-argument");
  });

  it("a length refusal shows the same sentence as the form's own check", async () => {
    mockCallable.mockRejectedValueOnce({
      code: "functions/invalid-argument",
      message: "durationDays out of range",
      details: { reason: "duration-out-of-range" },
    });
    render(<CreateCompetitionForm />);
    fillRequiredFields();
    clickCreate();

    const banner = await screen.findByRole("alert");
    expect(banner).toHaveTextContent(DURATION_OUT_OF_RANGE_MESSAGE);
    expect(banner).not.toHaveTextContent("functions/invalid-argument");
  });

  it("an unrecognised code never leaks the code or reason into the banner", async () => {
    mockCallable.mockRejectedValueOnce({
      code: "functions/internal",
      message: "boom",
      details: { reason: "secret-engine-reason" },
    });
    render(<CreateCompetitionForm />);
    fillRequiredFields();
    clickCreate();

    const banner = await screen.findByRole("alert");
    expect(banner).not.toHaveTextContent("functions/internal");
    expect(banner).not.toHaveTextContent("secret-engine-reason");
  });
});
