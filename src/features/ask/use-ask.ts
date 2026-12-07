"use client";

import { useCallback, useEffect, useReducer, useRef } from "react";
import { isAbortError, isApiError } from "@/lib/api/errors";
import type { AskInput } from "@/lib/api/schemas";
import { answerReducer, initialAnswerState, type AnswerError } from "./answer-reducer";
import { StreamProtocolError } from "./ask-events";
import { streamAnswer } from "./stream-answer";

function toAnswerError(error: unknown): AnswerError {
  if (isApiError(error)) {
    return { code: error.code, message: error.message, requestId: error.requestId };
  }
  if (error instanceof StreamProtocolError) {
    return { code: "protocol_error", message: error.message, requestId: null };
  }
  return {
    code: "network_error",
    message: error instanceof Error ? error.message : "The answer stream failed.",
    requestId: null,
  };
}

/**
 * Runs one streamed answer at a time for a collection. Starting a new question or
 * unmounting aborts the previous stream; events from an aborted request are dropped.
 */
export function useAsk(collectionId: string) {
  const [state, dispatch] = useReducer(answerReducer, initialAnswerState);
  const controllerRef = useRef<AbortController | null>(null);

  const ask = useCallback(
    async (input: AskInput) => {
      controllerRef.current?.abort();
      const controller = new AbortController();
      controllerRef.current = controller;
      const isCurrent = () => controllerRef.current === controller;

      dispatch({ type: "start", question: input.question });
      try {
        await streamAnswer(collectionId, input, {
          signal: controller.signal,
          onEvent: (event) => {
            if (isCurrent()) dispatch({ type: "event", event });
          },
        });
        if (isCurrent()) dispatch({ type: "end" });
      } catch (error) {
        if (!isCurrent()) return;
        if (controller.signal.aborted || isAbortError(error)) {
          dispatch({ type: "cancel" });
        } else {
          dispatch({ type: "fail", error: toAnswerError(error) });
        }
      } finally {
        if (isCurrent()) controllerRef.current = null;
      }
    },
    [collectionId],
  );

  const cancel = useCallback(() => {
    controllerRef.current?.abort();
  }, []);

  const reset = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    dispatch({ type: "reset" });
  }, []);

  // Abort when the component unmounts, or when Next hides the route (Activity).
  useEffect(() => () => controllerRef.current?.abort(), []);

  return { state, ask, cancel, reset };
}
