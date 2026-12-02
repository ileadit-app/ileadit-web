import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { CompetitionEditor } from "./CompetitionEditor";
import { normalizeCompetition, type ManagedCompetition } from "@/lib/manageCompetitions";

/**
 * When the editor deletes a superseded picture (WEB-MANAGE-COMPS-1 QA fix).
 *
 * Unlike `CompetitionEditor.test.tsx`, which stubs the upload field, this file
 * drives the REAL `ArtworkUploadField` inside the REAL editor. The editor stays
 * mounted after a save, so "upload, save, upload again" is the case that used
 * to delete the live picture before any save. Rule pinned here: an object the
 * editor replaced or removed is deleted only after a save has succeeded, and
 * never when the admin leaves, or the save fails.
 *
 * Mocked, and why (all boundaries that cannot run in jsdom, none of them logic
 * under test): `firebase/functions` (the callable), `@/lib/functions`,
 * `react-easy-crop`, `@/lib/imageCrop`, and `@/lib/artworkUpload` (network).
 */

const callableSpy = vi.fn();
vi.mock("firebase/functions", () => ({
  httpsCallable: (_client: unknown, name: string) => (payload: unknown) => callableSpy(name, payload),
}));
vi.mock("@/lib/functions", () => ({ getFunctionsClient: () => ({}) }));

vi.mock("react-easy-crop", async () => {
  const { useEffect } = await import("react");
  return {
    default: function MockCropper(props: {
      onCropComplete?: (a: unknown, b: { x: number; y: number; width: number; height: number }) => void;
      onCropSizeChange?: (size: { width: number; height: number }) => void;
    }) {
      const { onCropComplete, onCropSizeChange } = props;
      useEffect(() => {
        onCropComplete?.({}, { x: 0, y: 0, width: 400, height: 400 });
        onCropSizeChange?.({ width: 600, height: 200 });
      }, [onCropComplete, onCropSizeChange]);
      return <div data-testid="cropper" />;
    },
  };
});

vi.mock("@/lib/imageCrop", () => ({
  readFileAsDataUrl: vi.fn(async () => "data:image/png;base64,AAAA"),
  renderCroppedImage: vi.fn(async () => ({ blob: { size: 4096 } as Blob, mimeType: "image/png" as const })),
  getImageDimensions: vi.fn(async () => ({ width: 4000, height: 4000 })),
}));

const uploadCompetitionArtwork = vi.fn();
const deleteCompetitionArtwork = vi.fn<(path: string) => Promise<boolean>>(async () => true);
vi.mock("@/lib/artworkUpload", () => ({
  uploadCompetitionArtwork: (args: unknown) => uploadCompetitionArtwork(args),
  deleteCompetitionArtwork: (path: string) => deleteCompetitionArtwork(path),
}));

const ts = (iso: string) => ({ toMillis: () => Date.parse(iso) });

function scheduled(): ManagedCompetition {
  return normalizeCompetition("comp-1", {
    name: "Winter Warmers",
    description: "Keep warm.",
    imageUrl: "https://img.example/original.png",
    backgroundImageUrl: "https://img.example/banner.png",
    status: "scheduled",
    startDate: "2099-12-12",
    startTime: ts("2099-12-12T09:00:00Z"),
    durationDays: 7,
    playerCount: 3,
    timeZone: "Europe/London",
  });
}

const pathOf = (name: string) => `competitions/comp-1/tile-${name}.png`;
const urlOf = (name: string) => `https://storage.example/${name}.png`;

function renderEditor() {
  return render(
    <CompetitionEditor competition={scheduled()} onBack={vi.fn()} onChanged={vi.fn()} onDeleted={vi.fn()} />,
  );
}

/** Uploads a new competition image (the first file input on the page) that lands at `pathOf(name)`. */
async function uploadTile(name: string) {
  uploadCompetitionArtwork.mockImplementationOnce(() => ({
    outcome: Promise.resolve({ status: "success", downloadUrl: urlOf(name), storagePath: pathOf(name) }),
    cancel: vi.fn(),
  }));
  const before = uploadCompetitionArtwork.mock.calls.length;
  const input = document.querySelectorAll<HTMLInputElement>("input[type=file]")[0];
  fireEvent.change(input, { target: { files: [new File(["x"], "art.png", { type: "image/png" })] } });
  fireEvent.click(await screen.findByRole("button", { name: /use this crop/i }));
  await waitFor(() => expect(uploadCompetitionArtwork.mock.calls.length).toBe(before + 1));
  await waitFor(() => expect(screen.queryByTestId("cropper")).not.toBeInTheDocument());
  // The field has finished (and called onChange) once it offers Remove again.
  await waitFor(() => expect(screen.getByRole("button", { name: /remove competition image/i })).toBeInTheDocument());
}

function save() {
  fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
}

async function saveAndWait(nth: number) {
  save();
  await waitFor(() => expect(callableSpy).toHaveBeenCalledTimes(nth));
  await screen.findByText("Saved.");
}

function removeTile() {
  fireEvent.click(screen.getByRole("button", { name: /remove competition image/i }));
}

beforeEach(() => {
  callableSpy.mockReset();
  uploadCompetitionArtwork.mockReset();
  deleteCompetitionArtwork.mockClear();
  callableSpy.mockResolvedValue({ data: { ok: true } });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("editor: a picture it replaced or removed is deleted only after a save succeeds", () => {
  it("upload A, save, upload B, leave without saving: the saved picture A is untouched", async () => {
    const { unmount } = renderEditor();
    await uploadTile("A");
    await saveAndWait(1);
    expect(callableSpy.mock.calls[0][1]).toEqual({ competitionId: "comp-1", imageUrl: urlOf("A") });

    await uploadTile("B");
    // B replaced A on screen, but A is still what is saved.
    expect(deleteCompetitionArtwork).not.toHaveBeenCalled();

    unmount();
    expect(deleteCompetitionArtwork).not.toHaveBeenCalled();
    expect(callableSpy).toHaveBeenCalledTimes(1);
  });

  it("upload A, save, Remove, leave without saving: the saved picture A is untouched", async () => {
    const { unmount } = renderEditor();
    await uploadTile("A");
    await saveAndWait(1);

    removeTile();
    expect(deleteCompetitionArtwork).not.toHaveBeenCalled();

    unmount();
    expect(deleteCompetitionArtwork).not.toHaveBeenCalled();
    expect(callableSpy).toHaveBeenCalledTimes(1);
  });

  it("upload A, save, Remove, save: A is deleted only after the second save has succeeded", async () => {
    let finishSecondSave: (v: unknown) => void = () => {};
    renderEditor();
    await uploadTile("A");
    await saveAndWait(1);

    removeTile();
    callableSpy.mockImplementationOnce(() => new Promise((resolve) => (finishSecondSave = resolve)));
    save();
    await waitFor(() => expect(callableSpy).toHaveBeenCalledTimes(2));
    expect(callableSpy.mock.calls[1][1]).toEqual({ competitionId: "comp-1", imageUrl: null });
    // The save is still in flight: nothing may be deleted yet.
    expect(deleteCompetitionArtwork).not.toHaveBeenCalled();

    finishSecondSave({ data: { ok: true } });
    await waitFor(() => expect(deleteCompetitionArtwork).toHaveBeenCalledTimes(1));
    expect(deleteCompetitionArtwork).toHaveBeenCalledWith(pathOf("A"));
  });

  it("upload A, save, upload B, save: A is deleted after the second save, B is kept", async () => {
    renderEditor();
    await uploadTile("A");
    await saveAndWait(1);
    await uploadTile("B");
    expect(deleteCompetitionArtwork).not.toHaveBeenCalled();

    save();
    await waitFor(() => expect(callableSpy).toHaveBeenCalledTimes(2));
    expect(callableSpy.mock.calls[1][1]).toEqual({ competitionId: "comp-1", imageUrl: urlOf("B") });
    await waitFor(() => expect(deleteCompetitionArtwork).toHaveBeenCalledWith(pathOf("A")));
    expect(deleteCompetitionArtwork).not.toHaveBeenCalledWith(pathOf("B"));
    expect(deleteCompetitionArtwork).toHaveBeenCalledTimes(1);
  });

  it("a failed save deletes nothing, and the delete happens on the retry that succeeds", async () => {
    renderEditor();
    await uploadTile("A");
    await saveAndWait(1);

    removeTile();
    callableSpy.mockRejectedValueOnce({
      code: "functions/permission-denied",
      message: "no",
      details: { reason: "not-authorized" },
    });
    save();
    await waitFor(() => expect(callableSpy).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(deleteCompetitionArtwork).not.toHaveBeenCalled();

    save();
    await waitFor(() => expect(callableSpy).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(deleteCompetitionArtwork).toHaveBeenCalledWith(pathOf("A")));
    expect(deleteCompetitionArtwork).toHaveBeenCalledTimes(1);
  });

  it("an upload that finishes while an unrelated save is in flight never deletes the live picture", async () => {
    renderEditor();
    await uploadTile("A");
    await saveAndWait(1);

    // A name-only save goes out and stays in flight...
    let resolveSave: (v: unknown) => void = () => {};
    callableSpy.mockImplementationOnce(() => new Promise((r) => { resolveSave = r; }));
    fireEvent.change(screen.getByLabelText("Competition name"), { target: { value: "Winter Wonders" } });
    save();
    await waitFor(() => expect(callableSpy).toHaveBeenCalledTimes(2));
    expect(callableSpy.mock.calls[1][1]).toEqual({ competitionId: "comp-1", name: "Winter Wonders" });

    // ...while picture B finishes uploading and supersedes A on screen.
    await uploadTile("B");
    resolveSave({ data: { ok: true } });
    await screen.findByText("Saved.");
    // The stored imageUrl is still A: it must not have been deleted.
    expect(deleteCompetitionArtwork).not.toHaveBeenCalled();

    // The save that actually carries B deletes A, exactly once.
    await saveAndWait(3);
    expect(callableSpy.mock.calls[2][1]).toEqual({ competitionId: "comp-1", imageUrl: urlOf("B") });
    expect(deleteCompetitionArtwork).toHaveBeenCalledWith(pathOf("A"));
    expect(deleteCompetitionArtwork).toHaveBeenCalledTimes(1);

    // A later unrelated save deletes nothing more.
    fireEvent.change(screen.getByLabelText("Competition name"), { target: { value: "Winter Walkers" } });
    await saveAndWait(4);
    expect(deleteCompetitionArtwork).toHaveBeenCalledTimes(1);
  });

  it("replacing the picture the competition arrived with deletes nothing (its storage path is not known)", async () => {
    renderEditor();
    await uploadTile("A");
    await saveAndWait(1);
    expect(deleteCompetitionArtwork).not.toHaveBeenCalled();
    expect(callableSpy.mock.calls[0][1]).toEqual({ competitionId: "comp-1", imageUrl: urlOf("A") });
  });
});
