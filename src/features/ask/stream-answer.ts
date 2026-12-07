import { askUrl } from "@/lib/api/client";
import { ApiError, ERROR_CODES, apiErrorFromResponse, isAbortError } from "@/lib/api/errors";
import type { AskEvent, AskInput } from "@/lib/api/schemas";
import { readSseEvents } from "@/lib/sse/read-stream";
import { parseAskEvent } from "./ask-events";

export interface StreamAnswerOptions {
  signal: AbortSignal;
  onEvent: (event: AskEvent) => void;
  /** Lets tests or alternative transports substitute `fetch`. */
  fetchImpl?: typeof fetch;
}

/**
 * POSTs a question to the BFF and feeds each validated SSE event to `onEvent` as it
 * arrives. Resolves when the stream closes (whether or not a terminal event was seen;
 * the reducer decides what an early close means). Rejects with `ApiError` if the request
 * is refused, with `StreamProtocolError` on a contract violation, or with an
 * `AbortError` when `signal` fires.
 */
export async function streamAnswer(
  collectionId: string,
  input: AskInput,
  { signal, onEvent, fetchImpl = fetch }: StreamAnswerOptions,
): Promise<void> {
  let response: Response;
  try {
    response = await fetchImpl(askUrl(collectionId), {
      method: "POST",
      headers: { "content-type": "application/json", accept: "text/event-stream" },
      body: JSON.stringify(input),
      signal,
    });
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new ApiError({ status: 0, code: ERROR_CODES.networkError, message: "Network error" });
  }

  if (!response.ok) throw await apiErrorFromResponse(response);
  if (!response.body) {
    throw new ApiError({
      status: response.status,
      code: ERROR_CODES.invalidResponse,
      message: "The answer stream had no body",
      requestId: response.headers.get("x-request-id"),
    });
  }

  for await (const message of readSseEvents(response.body)) {
    const event = parseAskEvent(message);
    if (event) onEvent(event);
  }
}
