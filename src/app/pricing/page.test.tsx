import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import Pricing from "./page";

describe("Pricing page", () => {
  it("shows the shared pricing section under a single h1", () => {
    render(<Pricing />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/free company pilots in january/i);
    expect(screen.getByRole("heading", { level: 2 })).toBeInTheDocument();
  });

  it("MUT-TOKEN: body text uses a real colour token, not the undefined text-text-primary", () => {
    const { container } = render(<Pricing />);
    expect(screen.getByText(/up to 3 free pilot competitions/i).className).toContain("text-muted-foreground");
    expect(container.innerHTML).not.toContain("text-text-primary");
  });
});
