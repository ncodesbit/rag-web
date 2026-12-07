import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { IDS, makeCitation, makeHit } from "../../../test/fixtures/contract";
import type { PlacedCitation } from "./answer-reducer";
import { SourcesPanel } from "./sources-panel";

const sources = [
  makeHit(),
  makeHit({
    chunk_id: IDS.chunkB,
    filename: "config.md",
    heading: null,
    ordinal: 3,
    text: "Configuration is read from the environment.\nSet PORT to   change the listen port.",
  }),
];

const placed = (overrides: Partial<PlacedCitation> = {}): PlacedCitation => ({
  ...makeCitation(),
  offset: 0,
  ...overrides,
});

describe("SourcesPanel", () => {
  it("lists sources with number, filename, heading and chunk ordinal", () => {
    render(<SourcesPanel sources={sources} citations={[]} activeCitation={null} />);

    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveAttribute("id", "source-1");
    expect(items[0]).toHaveTextContent("[1]install.mdInstall > Docker · chunk 0");
    expect(items[1]).toHaveTextContent("No heading · chunk 3");
    expect(screen.queryByRole("mark")).not.toBeInTheDocument();
  });

  it("highlights the cited passage of the active citation", () => {
    const citation = placed();
    render(<SourcesPanel sources={sources} citations={[citation]} activeCitation={citation} />);

    const active = screen.getByRole("listitem", { current: true });
    expect(active).toHaveAttribute("id", "source-1");
    expect(active).toHaveTextContent("cited 1×");
    const mark = within(active).getByText("The API listens on port 8000.");
    expect(mark.tagName).toBe("MARK");
    expect(document.querySelectorAll("mark")).toHaveLength(1);
  });

  it("finds quotes whose whitespace and case differ from the chunk", () => {
    const citation = placed({
      source_index: 1,
      chunk_id: IDS.chunkB,
      filename: "config.md",
      cited_text: "set port to change the listen port.",
    });
    render(<SourcesPanel sources={sources} citations={[citation]} activeCitation={citation} />);

    const mark = document.querySelector("mark");
    expect(mark?.textContent).toBe("Set PORT to   change the listen port.");
    expect(mark?.closest("li")).toHaveAttribute("id", "source-2");
  });

  it("shows the cited text separately when it is not in the chunk verbatim", () => {
    const citation = placed({ cited_text: "A sentence the chunk does not contain." });
    render(<SourcesPanel sources={sources} citations={[citation]} activeCitation={citation} />);

    expect(document.querySelector("mark")).toBeNull();
    expect(screen.getByText(/not found verbatim in this chunk/)).toBeInTheDocument();
    expect(screen.getByText("A sentence the chunk does not contain.")).toBeInTheDocument();
  });

  it("expands long passages on request", async () => {
    const user = userEvent.setup();
    const long = makeHit({ text: "Lorem ipsum dolor sit amet. ".repeat(20) });
    render(<SourcesPanel sources={[long]} citations={[]} activeCitation={null} />);

    const toggle = screen.getByRole("button", { name: "Show more" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await user.click(toggle);
    expect(screen.getByRole("button", { name: "Show less" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  });

  it("distinguishes loading from no matches", () => {
    const { rerender } = render(
      <SourcesPanel sources={null} citations={[]} activeCitation={null} />,
    );
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    rerender(<SourcesPanel sources={[]} citations={[]} activeCitation={null} />);
    expect(
      screen.getByText("No passages in this collection matched the question."),
    ).toBeInTheDocument();
  });
});
