// @vitest-environment node
import { describe, expect, it } from "vitest";
import { byteStream } from "../../../test/fixtures/contract";
import { readSseEvents } from "./read-stream";

async function collect(stream: ReadableStream<Uint8Array>) {
  const events = [];
  for await (const event of readSseEvents(stream)) events.push(event);
  return events;
}

describe("readSseEvents", () => {
  it("reassembles a multi-byte UTF-8 character split across network chunks", async () => {
    const bytes = new TextEncoder().encode("data: café 🙂\n\n");
    // Cut inside the 4-byte emoji and inside the 2-byte "é".
    const emojiStart = bytes.indexOf(0xf0);
    const eAcute = bytes.indexOf(0xc3);
    const chunks = [
      bytes.slice(0, eAcute + 1),
      bytes.slice(eAcute + 1, emojiStart + 2),
      bytes.slice(emojiStart + 2),
    ];
    expect(await collect(byteStream(chunks))).toEqual([
      { event: "message", data: "café 🙂", id: undefined },
    ]);
  });

  it("delivers the final event when the stream ends without a blank line", async () => {
    const events = await collect(byteStream(["event: a\ndata: 1\n\n", "event: done\ndata: {}"]));
    expect(events.map((event) => event.event)).toEqual(["a", "done"]);
  });

  it("cancels the underlying stream when the consumer stops early", async () => {
    let cancelled = false;
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode("data: 1\n\ndata: 2\n\n"));
      },
      cancel() {
        cancelled = true;
      },
    });
    for await (const event of readSseEvents(stream)) {
      expect(event.data).toBe("1");
      break;
    }
    expect(cancelled).toBe(true);
  });
});
