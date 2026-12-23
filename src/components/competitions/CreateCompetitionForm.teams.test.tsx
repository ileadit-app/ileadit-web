import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { CreateCompetitionForm } from "./CreateCompetitionForm";
import { VISIBILITY_CONFIRM_LABEL } from "@/lib/createCompetitionVisibility";

/**
 * WEB-TEAMS-PORTAL-1: the Individual / Teams choice. Mocked at the callable
 * boundary only, so the wrapper, the refusal mapping and the form are real.
 */

const createCallable = vi.fn();
vi.mock("firebase/functions", () => ({ httpsCallable: () => createCallable }));
vi.mock("@/lib/functions", () => ({ getFunctionsClient: () => ({}) }));
const pushMock = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: pushMock }) }));

vi.setConfig({ testTimeout: 20000 });

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_TEAMS_ENABLED", "true");
  createCallable.mockReset().mockResolvedValue({ data: { competitionId: "comp_1" } });
  pushMock.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

const nameField = (n: number) => screen.getByLabelText(new RegExp(`^Team ${n} name`)) as HTMLInputElement;
const typeName = (n: number, value: string) => fireEvent.change(nameField(n), { target: { value } });
const minSize = () => screen.getByLabelText(/^Smallest team/);
const maxSize = () => screen.getByLabelText(/^Biggest team/);
const addButton = () => screen.getByText("Add a team").closest("button")!;

function openTeams() {
  render(<CreateCompetitionForm />);
  fireEvent.change(screen.getByLabelText(/competition name/i), { target: { value: "Spring Sprint" } });
  fireEvent.change(screen.getByLabelText(/^starts/i), { target: { value: "2099-06-01T09:00" } });
  fireEvent.click(screen.getByLabelText(VISIBILITY_CONFIRM_LABEL));
  fireEvent.click(screen.getByLabelText("Teams"));
}

const submit = () => fireEvent.click(screen.getByText("Create competition"));

function refuseWith(code: string, details?: object, message = "engine text") {
  createCallable.mockRejectedValue(Object.assign(new Error(message), { code: `functions/${code}`, details }));
}

describe("CreateCompetitionForm: teams", () => {
  it("shows no team option when the flag is off, and sends no teams", async () => {
    vi.stubEnv("NEXT_PUBLIC_TEAMS_ENABLED", "");
    render(<CreateCompetitionForm />);
    expect(screen.queryByText("Who competes?")).toBeNull();
    expect(screen.queryByLabelText("Teams")).toBeNull();
    fireEvent.change(screen.getByLabelText(/competition name/i), { target: { value: "Solo" } });
    fireEvent.change(screen.getByLabelText(/^starts/i), { target: { value: "2099-06-01T09:00" } });
    fireEvent.click(screen.getByLabelText(VISIBILITY_CONFIRM_LABEL));
    submit();
    await waitFor(() => expect(createCallable).toHaveBeenCalledTimes(1));
    expect(createCallable.mock.calls[0][0]).not.toHaveProperty("teams");
    expect(pushMock).toHaveBeenCalledWith("/dashboard");
  });

  it("starts on Individual, and Teams shows two rows plus the default team size", () => {
    render(<CreateCompetitionForm />);
    expect(screen.getByLabelText("Individual")).toBeChecked();
    expect(screen.queryByText(/^Teams \(/)).toBeNull();
    fireEvent.click(screen.getByLabelText("Teams"));
    expect(screen.getByText("Teams (2 of 20)")).toBeInTheDocument();
    expect(minSize()).toHaveValue(5);
    expect(maxSize()).toHaveValue(10);
    expect(screen.getByText(/Teams are 5 to 10 players\./)).toBeInTheDocument();
    expect(screen.queryByLabelText("Remove team 1")).toBeNull();
  });

  it("sends the teams in order, trimmed, with the chosen colours, then opens the competition", async () => {
    openTeams();
    typeName(1, " Sales ");
    typeName(2, "Ops");
    fireEvent.click(addButton());
    expect(nameField(3)).toHaveFocus();
    typeName(3, "Design");
    const thirdRow = nameField(3).closest("li")!;
    fireEvent.click(within(thirdRow).getByLabelText("Navy"));
    submit();
    await waitFor(() => expect(createCallable).toHaveBeenCalledTimes(1));
    expect(createCallable.mock.calls[0][0].teams).toEqual([
      { name: "Sales", colour: "#1F7A46" },
      { name: "Ops", colour: "#F8A92F" },
      { name: "Design", colour: "#192F5F" },
    ]);
    expect(createCallable.mock.calls[0][0]).toMatchObject({ minTeamSize: 5, maxTeamSize: 10 });
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith("/competitions/comp_1"));
  });

  it("sends no teams after switching back to Individual", async () => {
    openTeams();
    typeName(1, "Sales");
    fireEvent.click(screen.getByLabelText("Individual"));
    submit();
    await waitFor(() => expect(createCallable).toHaveBeenCalledTimes(1));
    for (const key of ["teams", "minTeamSize", "maxTeamSize"]) {
      expect(createCallable.mock.calls[0][0]).not.toHaveProperty(key);
    }
  });

  it("stops bad team sizes next to the field, then sends the fixed ones", async () => {
    openTeams();
    typeName(1, "Sales");
    typeName(2, "Ops");
    fireEvent.change(minSize(), { target: { value: "2" } });
    submit();
    expect(minSize()).toHaveAccessibleDescription("Enter a whole number from 3 to 50.");
    expect(screen.queryByText(/Teams are/)).toBeNull();
    fireEvent.change(minSize(), { target: { value: "12" } });
    submit();
    expect(maxSize()).toHaveAccessibleDescription(/can't be smaller than the smallest team/);
    expect(createCallable).not.toHaveBeenCalled();
    fireEvent.change(maxSize(), { target: { value: "20" } });
    expect(maxSize()).not.toHaveAttribute("aria-invalid");
    submit();
    await waitFor(() => expect(createCallable).toHaveBeenCalledTimes(1));
    expect(createCallable.mock.calls[0][0]).toMatchObject({ minTeamSize: 12, maxTeamSize: 20 });
  });

  it("ignores a bad team size after switching back to Individual", async () => {
    openTeams();
    fireEvent.change(minSize(), { target: { value: "" } });
    fireEvent.click(screen.getByLabelText("Individual"));
    submit();
    await waitFor(() => expect(createCallable).toHaveBeenCalledTimes(1));
  });

  it("blocks blank and duplicate names next to the field, and clears them as they are fixed", () => {
    openTeams();
    typeName(1, "Sales");
    submit();
    expect(createCallable).not.toHaveBeenCalled();
    expect(nameField(2)).toHaveAccessibleDescription(/give this team a name/i);
    typeName(2, "SALES");
    expect(nameField(2)).toHaveAccessibleDescription(/already has this name/i);
    typeName(2, "Ops");
    expect(nameField(2)).not.toHaveAttribute("aria-invalid");
  });

  it("counts emoji as single characters in the counter and the limit", () => {
    openTeams();
    typeName(1, "🎉".repeat(30));
    typeName(2, "🎉".repeat(31));
    submit();
    expect(nameField(1).closest("li")).toHaveTextContent("30/30");
    expect(nameField(1)).not.toHaveAttribute("aria-invalid");
    expect(nameField(2)).toHaveAccessibleDescription(/30 characters or fewer/i);
    expect(createCallable).not.toHaveBeenCalled();
  });

  it("stops at 20 teams, and never goes below 2", () => {
    openTeams();
    for (let i = 0; i < 18; i += 1) fireEvent.click(addButton());
    expect(screen.getByText("Teams (20 of 20)")).toBeInTheDocument();
    expect(addButton()).toBeDisabled();
    for (let i = 0; i < 18; i += 1) fireEvent.click(screen.getByLabelText("Remove team 1"));
    expect(screen.getByText("Teams (2 of 20)")).toBeInTheDocument();
    expect(screen.queryByLabelText("Remove team 1")).toBeNull();
    expect(nameField(1)).toHaveFocus();
  });

  it.each([
    ["failed-precondition", { reason: "teams-disabled" }, /aren't available yet/],
    ["invalid-argument", { reason: "too-many-teams", max: 20 }, /too many teams/],
    ["invalid-argument", { reason: "bad-team-size" }, /whole numbers from 3 to 50/],
    ["failed-precondition", { reason: "team-prize-not-allowed" }, /can't have a prize/],
    ["invalid-argument", { reason: "name-not-allowed", field: "name" }, /that text is not allowed/i],
  ])("explains a %s %o refusal without engine wording", async (code, details, copy) => {
    openTeams();
    typeName(1, "Sales");
    typeName(2, "Ops");
    refuseWith(code, details, "starts in days");
    submit();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(copy);
    expect(alert.textContent).not.toMatch(/functions\/|starts in days|teams-disabled|bad-team-size|name-not-allowed/);
    expect(pushMock).not.toHaveBeenCalled();
  });

  it("puts a word-filter refusal on the right team until that name changes", async () => {
    openTeams();
    typeName(1, "Sales");
    typeName(2, "Badword");
    refuseWith("invalid-argument", { reason: "name-not-allowed", field: "teams.1.name" });
    submit();
    await screen.findByRole("alert");
    expect(nameField(2)).toHaveAccessibleDescription(/team name is not allowed/i);
    expect(nameField(1)).not.toHaveAttribute("aria-invalid");
    typeName(2, "Ops");
    expect(nameField(2)).not.toHaveAttribute("aria-invalid");
  });
});
