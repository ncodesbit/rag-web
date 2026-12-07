import { createSseParser, type SseEvent, type SseParserOptions } from "./parser";

/**
 * Reads a byte stream (e.g. `response.body`) as server-sent events.
 *
 * Bytes are decoded with a streaming TextDecoder so a multi-byte UTF-8 character split
 * across network chunks is reassembled correctly before it reaches the parser. If the
 * consumer stops iterating early, the underlying stream is cancelled.
 */
export async function* readSseEvents(
  body: ReadableStream<Uint8Array>,
  options?: SseParserOptions,
): AsyncGenerator<SseEvent, void, undefined> {
  const reader = body.getReader();
  const decoder = new TextDecoder("utf-8");
  const parser = createSseParser(options);
  let finished = false;

  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      yield* parser.push(decoder.decode(value, { stream: true }));
    }
    yield* parser.push(decoder.decode());
    yield* parser.end();
    finished = true;
  } finally {
    if (!finished) {
      await reader.cancel().catch(() => undefined);
    }
    reader.releaseLock();
  }
}
