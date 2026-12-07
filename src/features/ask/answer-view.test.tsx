import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { AskEvent } from "@/lib/api/schemas";
import { IDS, makeCitation, makeHit } from "../../../test/fixtures/contract";
import { answerFrom } from "../../../test/answer-state";
import { AnswerView } from "./answer-view";

type EventOf<T extends AskEvent["type"]> = Extract<AskEvent, { type: T }>;

const sources: EventOf<"sources"> = {
  type: "sources",
  data: {
    sources: [makeHit(), makeHit({ chunk_id: IDS.chunkB, filename: "config.md", ordinal: 3 })],
  },
};

const done: EventOf<"done"> = {
  type: "done",
  data: {
    provider: "anthropic",
    model: "claude-opus-5-5",
    stop_reason: "end_turn",
    usage: { input_tokens: 1812, output_tokens: 64 },
  },
};

/** Two blocks; the second is cited mid-stream, then keeps streaming. */
const citedAnswer = answerFrom("Which port does the API use?", [
  sources,
  { type: "block_start", data: { index: 0 } },
  { type: "delta", data: { index: 0, text: "Run it with Docker Compose. " } },
  { type: "block_start", data: { index: 1 } },
  { type: "delta", data: { index: 1, text: "The API listens on port 8000." } },
  { type: "citation", data: { index: 1, citation: makeCitation() } },
  {
    type: "citation",
    data: {
      index: 1,
      citation: makeCitation({
        source_index: 1,
        chunk_id: IDS.chunkB,
        filename: "config.md",
        cited_text: "PORT",
      }),
    },
  },
  { type: "delta", data: { index: 1, text: " Set PORT to change it." } },
  done,
]);

describe("AnswerView", () => {
  it("renders citation markers inline where the citations arrived", () => {
    render(<AnswerView state={citedAnswer} active={null} onSelectCitation={vi.fn()} />);

    const answer = screen.getByTestId("answer");
    expect(answer).toHaveTextContent(
      "Run it with Docker Compose. The API listens on port 8000.[1][2] Set PORT to change it.",
      { normalizeWhitespace: false },
    );
    const markers = within(answer).getAllByRole("button");
    expect(markers.map((marker) => marker.getAttribute("aria-label"))).toEqual([
      "Citation 1: install.md",
      "Citation 2: config.md",
    ]);
    expect(markers[0]).toHaveAttribute("aria-controls", "source-1");
    expect(markers[0]).toHaveAttribute("aria-pressed", "false");
  });

  it("selects a citation on click and deselects it on a second click", async () => {
    const user = userEvent.setup();
    const onSelectCitation = vi.fn();
    const { rerender } = render(
      <AnswerView state={citedAnswer} active={null} onSelectCitation={onSelectCitation} />,
    );

    await user.click(screen.getByRole("button", { name: "Citation 2: config.md" }));
    expect(onSelectCitation).toHaveBeenLastCalledWith({ blockIndex: 1, citationIndex: 1 });

    rerender(
      <AnswerView
        state={citedAnswer}
        active={{ blockIndex: 1, citationIndex: 1 }}
        onSelectCitation={onSelectCitation}
      />,
    );
    const marker = screen.getByRole("button", { name: "Citation 2: config.md" });
    expect(marker).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Citation 1: install.md" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );

    await user.click(marker);
    expect(onSelectCitation).toHaveBeenLastCalledWith(null);
  });

  it("shows provider, model and token usage once the stream is done", () => {
    render(<AnswerView state={citedAnswer} active={null} onSelectCitation={vi.fn()} />);
    expect(screen.getByTestId("answer-meta")).toHaveTextContent(
      "anthropic · claude-opus-5-5 · 1,812 in / 64 out tokens",
    );
    expect(screen.getByRole("status")).toHaveTextContent("Answer complete");
    expect(screen.getByTestId("answer")).toHaveAttribute("aria-busy", "false");
  });

  it("marks the live region busy while streaming", () => {
    const streaming = answerFrom("q", [sources, { type: "block_start", data: { index: 0 } }]);
    render(<AnswerView state={streaming} active={null} onSelectCitation={vi.fn()} />);
    expect(screen.getByTestId("answer")).toHaveAttribute("aria-busy", "true");
    expect(screen.getByText("Writing answer…")).toBeInTheDocument();
    expect(screen.queryByTestId("answer-meta")).not.toBeInTheDocument();
  });

  it("explains extractive answers", () => {
    const extractive = answerFrom("q", [
      sources,
      { type: "block_start", data: { index: 0 } },
      { type: "delta", data: { index: 0, text: "The API listens on port 8000." } },
      { type: "citation", data: { index: 0, citation: makeCitation() } },
      {
        type: "done",
        data: { provider: "extractive", model: null, stop_reason: null, usage: null },
      },
    ]);
    render(<AnswerView state={extractive} active={null} onSelectCitation={vi.fn()} />);
    expect(screen.getByText("Extractive mode")).toBeInTheDocument();
    expect(screen.getByTestId("answer-meta")).toHaveTextContent(/^extractive$/);
  });

  it("explains refusals", () => {
    const refusal = answerFrom("q", [
      sources,
      { type: "done", data: { ...done.data, stop_reason: "refusal" } },
    ]);
    render(<AnswerView state={refusal} active={null} onSelectCitation={vi.fn()} />);
    expect(screen.getByText("The model declined to answer")).toBeInTheDocument();
  });

  it("keeps the partial answer when the stream drops, with the request ID", () => {
    const interrupted = answerFrom(
      "q",
      [
        sources,
        { type: "block_start", data: { index: 0 } },
        { type: "delta", data: { index: 0, text: "Partial" } },
      ],
      {
        type: "fail",
        error: {
          code: "stream_interrupted",
          message: "The connection closed.",
          requestId: "req-42",
        },
      },
    );
    render(<AnswerView state={interrupted} active={null} onSelectCitation={vi.fn()} />);

    expect(screen.getByTestId("answer")).toHaveTextContent("Partial");
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Connection lost");
    expect(alert).toHaveTextContent("The connection closed.");
    expect(alert).toHaveTextContent("Request ID: req-42");
  });

  it("says when the user stopped the answer", () => {
    const cancelled = answerFrom(
      "q",
      [
        sources,
        { type: "block_start", data: { index: 0 } },
        { type: "delta", data: { index: 0, text: "Half" } },
      ],
      { type: "cancel" },
    );
    render(<AnswerView state={cancelled} active={null} onSelectCitation={vi.fn()} />);
    expect(screen.getByText("Stopped. Showing the partial answer.")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Answer stopped");
  });
});
