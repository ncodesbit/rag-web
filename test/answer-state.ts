import {
  answerReducer,
  initialAnswerState,
  type AnswerAction,
  type AnswerState,
} from "@/features/ask/answer-reducer";
import type { AskEvent } from "@/lib/api/schemas";

/** Builds an answer state by replaying stream events through the real reducer. */
export function answerFrom(
  question: string,
  events: AskEvent[],
  finish: AnswerAction | null = null,
): AnswerState {
  let state = answerReducer(initialAnswerState, { type: "start", question });
  for (const event of events) state = answerReducer(state, { type: "event", event });
  if (finish) state = answerReducer(state, finish);
  return state;
}
