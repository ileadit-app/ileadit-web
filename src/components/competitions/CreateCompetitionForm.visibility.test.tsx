import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { CreateCompetitionForm } from "./CreateCompetitionForm";
import {
  VISIBILITY_CONFIRM_LABEL,
  VISIBILITY_NOTICE_EVERYONE,
  createVisibilityMode,
  visibilityNeedsConfirmation,
  visibilityNoticeLocal,
} from "@/lib/createCompetitionVisibility";

/**
 * The visibility notice and confirm step follow what the organiser chose
 * (WEB-CREATE-GUARD-REFRESH). PR #12 assumed every competition was public;
 * Invite only (INVITE-2) and Local to (LOCAL-2) now exist, so:
 *   - open to everyone: notice + confirmation;
 *   - local to a town:  its own notice + confirmation, and a tick given for
 *     "everyone" does not carry over;
 *   - invite only:      no notice, no confirmation, submit enabled.
 * Mocked at the callable boundary only, as in the sibling create-form tests.
 */

const searchCallable = vi.fn();
const createCallable = vi.fn();
vi.mock("firebase/functions", () => ({
  httpsCallable: (_client: unknown, name: string) => (name === "searchCities" ? searchCallable : createCallable),
}));
vi.mock("@/lib/functions", () => ({ getFunctionsClient: () => ({}) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

// Heavy form + city picker: give each test room on a loaded machine, like the sibling suites.
vi.setConfig({ testTimeout: 20000 });

const LEEDS = {
  cityId: 2644688,
  name: "Leeds",
  regionName: "England",
  countryIso2: "GB",
  countryName: "United Kingdom",
  label: "Leeds, England, United Kingdom",
};

beforeEach(() => {
  searchCallable.mockReset();
  createCallable.mockReset();
  createCallable.mockResolvedValue({ data: { competitionId: "comp_1" } });
  searchCallable.mockResolvedValue({ data: { results: [LEEDS] } });
});

const confirmBox = () => screen.queryByRole("checkbox", { name: VISIBILITY_CONFIRM_LABEL }) as HTMLInputElement | null;
const createButton = () => screen.getByRole("button", { name: /create competition/i });
const inviteOnlyBox = () => screen.getByRole("checkbox", { name: /invite only/i });

async function pickLeeds() {
  fireEvent.change(screen.getByLabelText("Town"), { target: { value: "lee" } });
  const option = await screen.findByText(LEEDS.label, undefined, { timeout: 4000 });
  fireEvent.mouseDown(option);
  await screen.findByTestId("city-picker-selected");
}

function fillRequiredFields() {
  fireEvent.change(screen.getByLabelText(/competition name/i), { target: { value: "Acme step-off" } });
  fireEvent.change(screen.getByLabelText(/^starts/i), { target: { value: "2099-06-01T09:00" } });
}

describe("createVisibilityMode", () => {
  it("invite only wins; a town makes it local; otherwise everyone; only invite only skips the confirmation", () => {
    expect(createVisibilityMode(true, true)).toBe("invite-only");
    expect(createVisibilityMode(true, false)).toBe("invite-only");
    expect(createVisibilityMode(false, true)).toBe("local");
    expect(createVisibilityMode(false, false)).toBe("everyone");
    expect(visibilityNeedsConfirmation("everyone")).toBe(true);
    expect(visibilityNeedsConfirmation("local")).toBe(true);
    expect(visibilityNeedsConfirmation("invite-only")).toBe(false);
  });
});

describe("CreateCompetitionForm — notice and confirmation by visibility", () => {
  it("open to everyone: shows the notice and an unticked confirmation, and the button is disabled", () => {
    render(<CreateCompetitionForm />);
    expect(screen.getByText(VISIBILITY_NOTICE_EVERYONE)).toBeInTheDocument();
    expect(confirmBox()?.checked).toBe(false);
    expect(createButton()).toBeDisabled();
  });

  it("invite only: no notice, no confirmation, button enabled, and it submits", async () => {
    render(<CreateCompetitionForm />);
    fireEvent.click(inviteOnlyBox());

    expect(screen.queryByText(VISIBILITY_NOTICE_EVERYONE)).not.toBeInTheDocument();
    expect(confirmBox()).toBeNull();
    expect(createButton()).toBeEnabled();

    fillRequiredFields();
    fireEvent.click(createButton());
    await waitFor(() => expect(createCallable).toHaveBeenCalledTimes(1));
    expect(createCallable.mock.calls[0][0]).toMatchObject({ inviteOnly: true });
  });

  it("switching invite only off again brings the notice back and re-locks the button", () => {
    render(<CreateCompetitionForm />);
    fireEvent.click(inviteOnlyBox());
    fireEvent.click(inviteOnlyBox());
    expect(screen.getByText(VISIBILITY_NOTICE_EVERYONE)).toBeInTheDocument();
    expect(createButton()).toBeDisabled();
  });

  it("local: names the town and distance, and a tick given for 'everyone' does not carry over", async () => {
    render(<CreateCompetitionForm />);
    fireEvent.click(confirmBox() as HTMLInputElement);
    expect(createButton()).toBeEnabled();

    await pickLeeds();

    expect(screen.queryByText(VISIBILITY_NOTICE_EVERYONE)).not.toBeInTheDocument();
    expect(screen.getByText(visibilityNoticeLocal("Leeds", 25))).toBeInTheDocument();
    expect(confirmBox()?.checked).toBe(false);
    expect(createButton()).toBeDisabled();

    fireEvent.click(confirmBox() as HTMLInputElement);
    expect(createButton()).toBeEnabled();
  });
});
