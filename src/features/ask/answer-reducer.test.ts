import { describe, expect, it } from "vitest";
import type { AskEvent } from "@/lib/api/schemas";
import { makeCitation, makeHit } from "../../../test/fixtures/contract";
import {
  answerReducer,
  answerText,
  citationNumber,
  initialAnswerState,
  type AnswerAction,
  type AnswerState,
} from "./answer-reducer";

const done: AskEvent = {
  type: "done",
  data: {
    provider: "anthropic",
    model: "claude-opus-5-5",
    stop_reason: "end_turn",
    usage: { input_tokens: 10, output_tokens: 5 },
  },
};

function run(events: AskEvent[], extra: AnswerAction[] = []): AnswerState {
  const actions: AnswerAction[] = [
    { type: "start", question: "How do I install it?" },
    ...events.map((event): AnswerAction => ({ type: "event", event })),
    ...extra,
  ];
  return actions.reduce(answerReducer, initialAnswerState);
}

describe("answerReducer", () => {
  it("assembles blocks, records where each citation arrived, and finishes on done", () => {
    const citation = makeCitation();
    const state = run([
      { type: "sources", data: { sources: [makeHit()] } },
      { type: "block_start", data: { index: 0 } },
      { type: "delta", data: { index: 0, text: "Use Docker " } },
      { type: "delta", data: { index: 0, text: "Compose." } },
      { type: "citation", data: { index: 0, citation } },
      { type: "block_start", data: { index: 1 } },
      { type: "citation", data: { index: 1, citation: { ...citation, source_index: 0 } } },
      { type: "delta", data: { index: 1, text: " Then open port 8000." } },
      done,
    ]);

    expect(state.status).toBe("done");
    expect(state.question).toBe("How do I install it?");
    expect(state.sources).toHaveLength(1);
    expect(state.blocks).toEqual([
      { text: "Use Docker Compose.", citations: [{ ...citation, offset: 19 }] },
      { text: " Then open port 8000.", citations: [{ ...citation, offset: 0 }] },
    ]);
    expect(state.done).toEqual(done.data);
    expect(answerText(state)).toBe("Use Docker Compose. Then open port 8000.");
  });

  it("starts streaming with a clean slate, discarding the previous answer", () => {
    const previous = run([{ type: "delta", data: { index: 0, text: "old" } }, done]);
    const next = answerReducer(previous, { type: "start", question: "new" });
    expect(next).toEqual({ ...initialAnswerState, status: "streaming", question: "new" });
  });

  it("creates blocks implicitly when deltas or citations arrive before block_start", () => {
    const state = run([
      { type: "delta", data: { index: 0, text: "a" } },
      { type: "citation", data: { index: 2, citation: makeCitation() } },
    ]);
    expect(state.blocks.map((block) => block.text)).toEqual(["a", "", ""]);
    expect(state.blocks[2]?.citations).toHaveLength(1);
  });

  it("ignores a repeated block_start and empty deltas without changing identity", () => {
    const started = run([{ type: "block_start", data: { index: 0 } }]);
    const again = answerReducer(started, {
      type: "event",
      event: { type: "block_start", data: { index: 0 } },
    });
    const empty = answerReducer(again, {
      type: "event",
      event: { type: "delta", data: { index: 0, text: "" } },
    });
    expect(again).toBe(started);
    expect(empty).toBe(started);
  });

  it("keeps the partial answer and reports the error event", () => {
    const state = run([
      { type: "delta", data: { index: 0, text: "Partial" } },
      { type: "error", data: { code: "llm_unavailable", message: "Model unavailable" } },
    ]);
    expect(state.status).toBe("error");
    expect(state.error).toEqual({
      code: "llm_unavailable",
      message: "Model unavailable",
      requestId: null,
    });
    expect(answerText(state)).toBe("Partial");
  });

  it("treats a stream that closes without a terminal event as interrupted", () => {
    const state = run([{ type: "delta", data: { index: 0, text: "Half" } }], [{ type: "end" }]);
    expect(state.status).toBe("error");
    expect(state.error?.code).toBe("stream_interrupted");
  });

  it("does not change a finished answer when the connection closes", () => {
    const finished = run([done]);
    expect(answerReducer(finished, { type: "end" })).toBe(finished);
  });

  it("ignores events that arrive after a terminal state", () => {
    const late: AnswerAction = {
      type: "event",
      event: { type: "delta", data: { index: 0, text: "late" } },
    };
    const finished = run([done]);
    expect(answerReducer(finished, late)).toBe(finished);

    const cancelled = run(
      [{ type: "delta", data: { index: 0, text: "kept" } }],
      [{ type: "cancel" }],
    );
    expect(cancelled.status).toBe("cancelled");
    expect(answerReducer(cancelled, late)).toBe(cancelled);
    expect(answerText(cancelled)).toBe("kept");
  });

  it("ignores stream events while idle", () => {
    const state = answerReducer(initialAnswerState, { type: "event", event: done });
    expect(state).toBe(initialAnswerState);
  });

  it("records transport failures only while streaming", () => {
    const error = { code: "network_error", message: "offline", requestId: "req-1" };
    expect(run([], [{ type: "fail", error }]).error).toEqual(error);
    const finished = run([done]);
    expect(answerReducer(finished, { type: "fail", error })).toBe(finished);
  });

  it("resets to idle", () => {
    expect(answerReducer(run([done]), { type: "reset" })).toBe(initialAnswerState);
  });

  it("numbers citations from 1", () => {
    expect(citationNumber({ source_index: 0 })).toBe(1);
    expect(citationNumber({ source_index: 4 })).toBe(5);
  });
});
