import type { AskDoneData, AskEvent, Citation, SearchHit } from "@/lib/api/schemas";
import { ERROR_CODES } from "@/lib/api/errors";

/**
 * Pure state machine that assembles a streamed answer from ask-stream events.
 *
 *   idle ──start──▶ streaming ──done──▶ done
 *                       │ ├──error / fail / end-without-done──▶ error
 *                       │ └──cancel──▶ cancelled
 *
 * Only the `streaming` state accepts stream events; anything arriving after a terminal
 * state is ignored, so a late chunk from an aborted request cannot corrupt a newer one.
 */

export interface PlacedCitation extends Citation {
  /** Length of the block's text when the citation arrived: where its marker belongs. */
  offset: number;
}

export interface AnswerBlockState {
  text: string;
  citations: PlacedCitation[];
}

export type AnswerStatus = "idle" | "streaming" | "done" | "error" | "cancelled";

export interface AnswerError {
  code: string;
  message: string;
  requestId: string | null;
}

export interface AnswerState {
  status: AnswerStatus;
  question: string | null;
  /** `null` until the `sources` event arrives. */
  sources: SearchHit[] | null;
  blocks: AnswerBlockState[];
  done: AskDoneData | null;
  error: AnswerError | null;
}

export type AnswerAction =
  | { type: "start"; question: string }
  | { type: "event"; event: AskEvent }
  | { type: "end" }
  | { type: "cancel" }
  | { type: "fail"; error: AnswerError }
  | { type: "reset" };

export const initialAnswerState: AnswerState = {
  status: "idle",
  question: null,
  sources: null,
  blocks: [],
  done: null,
  error: null,
};

/** Returns a blocks array that has a block at `index`, creating any missing ones. */
function withBlock(blocks: AnswerBlockState[], index: number): AnswerBlockState[] {
  if (index < blocks.length) return blocks;
  const next = blocks.slice();
  while (next.length <= index) next.push({ text: "", citations: [] });
  return next;
}

function updateBlock(
  blocks: AnswerBlockState[],
  index: number,
  update: (block: AnswerBlockState) => AnswerBlockState,
): AnswerBlockState[] {
  const next = withBlock(blocks, index).slice();
  const block = next[index];
  if (block) next[index] = update(block);
  return next;
}

function applyEvent(state: AnswerState, event: AskEvent): AnswerState {
  switch (event.type) {
    case "sources":
      return { ...state, sources: event.data.sources };

    case "block_start": {
      const blocks = withBlock(state.blocks, event.data.index);
      return blocks === state.blocks ? state : { ...state, blocks };
    }

    case "delta": {
      if (event.data.text === "") return state;
      const { index, text } = event.data;
      return {
        ...state,
        blocks: updateBlock(state.blocks, index, (block) => ({
          ...block,
          text: block.text + text,
        })),
      };
    }

    case "citation": {
      const { index, citation } = event.data;
      return {
        ...state,
        blocks: updateBlock(state.blocks, index, (block) => ({
          ...block,
          citations: [...block.citations, { ...citation, offset: block.text.length }],
        })),
      };
    }

    case "done":
      return { ...state, status: "done", done: event.data };

    case "error":
      return {
        ...state,
        status: "error",
        error: { code: event.data.code, message: event.data.message, requestId: null },
      };
  }
}

export function answerReducer(state: AnswerState, action: AnswerAction): AnswerState {
  switch (action.type) {
    case "start":
      return { ...initialAnswerState, status: "streaming", question: action.question };

    case "reset":
      return initialAnswerState;

    case "event":
      return state.status === "streaming" ? applyEvent(state, action.event) : state;

    case "end":
      // The connection closed. If no terminal event arrived, the answer is incomplete.
      return state.status === "streaming"
        ? {
            ...state,
            status: "error",
            error: {
              code: ERROR_CODES.streamInterrupted,
              message: "The connection closed before the answer finished.",
              requestId: null,
            },
          }
        : state;

    case "cancel":
      return state.status === "streaming" ? { ...state, status: "cancelled" } : state;

    case "fail":
      return state.status === "streaming"
        ? { ...state, status: "error", error: action.error }
        : state;
  }
}

/** Full answer text, blocks joined (matches the non-streaming `answer` field). */
export function answerText(state: Pick<AnswerState, "blocks">): string {
  return state.blocks.map((block) => block.text).join("");
}

/** Display number for a citation marker: sources are numbered from 1. */
export function citationNumber(citation: Pick<Citation, "source_index">): number {
  return citation.source_index + 1;
}
