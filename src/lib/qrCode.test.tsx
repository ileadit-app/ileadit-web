import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import QRCode from "qrcode";
import { useQrDataUrl } from "./qrCode";

vi.mock("qrcode", () => ({ default: { toDataURL: vi.fn() } }));
const toDataURL = vi.mocked(QRCode.toDataURL as unknown as (value: string) => Promise<string>);

beforeEach(() => {
  toDataURL.mockReset();
});

it("never returns the previous link's QR while the next one is being drawn", async () => {
  let finishSecond: (url: string) => void = () => {};
  toDataURL
    .mockResolvedValueOnce("data:first")
    .mockReturnValueOnce(new Promise((resolve) => (finishSecond = resolve)));

  const { result, rerender } = renderHook(({ value }) => useQrDataUrl(value), {
    initialProps: { value: "https://ileadit.co.uk/invite/AAAA2222" },
  });
  await waitFor(() => expect(result.current).toEqual({ status: "success", dataUrl: "data:first" }));

  rerender({ value: "https://ileadit.co.uk/invite/BBBB3333" });
  expect(result.current).toEqual({ status: "loading" });

  await act(async () => finishSecond("data:second"));
  expect(result.current).toEqual({ status: "success", dataUrl: "data:second" });
});
