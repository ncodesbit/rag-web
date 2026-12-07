import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { StatusBadge } from "./status-badge";

function renderBadge(ui: React.ReactElement) {
  return render(<TooltipProvider delayDuration={0}>{ui}</TooltipProvider>);
}

describe("StatusBadge", () => {
  it.each([
    ["pending", "Pending"],
    ["processing", "Processing"],
    ["ready", "Ready"],
    ["failed", "Failed"],
  ] as const)("labels %s documents", (status, label) => {
    renderBadge(<StatusBadge status={status} />);
    expect(screen.getByText(label)).toBeInTheDocument();
    // Without an error there is nothing to reveal, so nothing to focus.
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("ignores an error on documents that did not fail", () => {
    renderBadge(<StatusBadge status="ready" error="stale error" />);
    expect(screen.queryByText(/stale error/)).not.toBeInTheDocument();
  });

  it("exposes the ingestion error of a failed document to keyboard and screen reader users", async () => {
    const user = userEvent.setup();
    renderBadge(<StatusBadge status="failed" error="PDF has no extractable text" />);

    const trigger = screen.getByRole("button", { name: "Failed: PDF has no extractable text" });
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

    await user.tab();
    expect(trigger).toHaveFocus();
    expect(await screen.findByRole("tooltip")).toHaveTextContent("PDF has no extractable text");
    expect(trigger).toHaveAccessibleDescription("PDF has no extractable text");
  });
});
