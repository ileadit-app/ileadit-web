import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SiteChrome from "./SiteChrome";

const { usePathname } = vi.hoisted(() => ({ usePathname: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname }));

describe("SiteChrome", () => {
  beforeEach(() => usePathname.mockReset());

  it("leaves the site menu and footer off the invite page", () => {
    usePathname.mockReturnValue("/invite/BEAN26");
    render(<SiteChrome>menu</SiteChrome>);
    expect(screen.queryByText("menu")).not.toBeInTheDocument();
  });

  it.each(["/", "/download", "/competitions/abc/invite"])("keeps them on %s", (path) => {
    usePathname.mockReturnValue(path);
    render(<SiteChrome>menu</SiteChrome>);
    expect(screen.getByText("menu")).toBeInTheDocument();
  });
});
