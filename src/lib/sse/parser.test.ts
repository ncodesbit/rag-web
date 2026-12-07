import { describe, expect, it, vi } from "vitest";
import { createSseParser, type SseEvent } from "./parser";

function parseAll(chunks: string[]): SseEvent[] {
  const parser = createSseParser();
  return [...chunks.flatMap((chunk) => parser.push(chunk)), ...parser.end()];
}

const parseWhole = (text: string) => parseAll([text]);

describe("createSseParser", () => {
  it("parses event and data fields and dispatches on a blank line", () => {
    expect(parseWhole('event: delta\ndata: {"index":0}\n\n')).toEqual([
      { event: "delta", data: '{"index":0}', id: undefined },
    ]);
  });

  it('defaults the event type to "message" and resets it after each dispatch', () => {
    const events = parseWhole("event: custom\ndata: a\n\ndata: b\n\n");
    expect(events.map((event) => event.event)).toEqual(["custom", "message"]);
  });

  it("joins multi-line data with newlines", () => {
    expect(parseWhole("data: line one\ndata: line two\ndata:\ndata: four\n\n")[0]?.data).toBe(
      "line one\nline two\n\nfour",
    );
  });

  it("handles LF, CRLF and bare CR line endings", () => {
    const expected = [
      { event: "a", data: "1", id: undefined },
      { event: "b", data: "2", id: undefined },
    ];
    expect(parseWhole("event: a\ndata: 1\n\nevent: b\ndata: 2\n\n")).toEqual(expected);
    expect(parseWhole("event: a\r\ndata: 1\r\n\r\nevent: b\r\ndata: 2\r\n\r\n")).toEqual(expected);
    expect(parseWhole("event: a\rdata: 1\r\revent: b\rdata: 2\r\r")).toEqual(expected);
    expect(parseWhole("event: a\r\ndata: 1\n\revent: b\rdata: 2\r\n\n")).toEqual(expected);
  });

  it("treats a CRLF split across chunks as one line ending", () => {
    const parser = createSseParser();
    expect(parser.push("data: x\r")).toEqual([]);
    // If the LF were treated as a second line ending, this would dispatch early.
    expect(parser.push("\ndata: y\r")).toEqual([]);
    expect(parser.push("\n\r\n")).toEqual([{ event: "message", data: "x\ny", id: undefined }]);
  });

  it("ignores comment lines and reports them", () => {
    const onComment = vi.fn();
    const parser = createSseParser({ onComment });
    const events = [...parser.push(": ping\n\ndata: real\n:another\n\n"), ...parser.end()];
    expect(events).toEqual([{ event: "message", data: "real", id: undefined }]);
    expect(onComment).toHaveBeenNthCalledWith(1, "ping");
    expect(onComment).toHaveBeenNthCalledWith(2, "another");
  });

  it("does not dispatch messages that have no data", () => {
    expect(parseWhole("event: lonely\n\n: comment only\n\n")).toEqual([]);
  });

  it("strips exactly one leading space from values", () => {
    expect(parseWhole("data:no-space\n\n")[0]?.data).toBe("no-space");
    expect(parseWhole("data:  two spaces\n\n")[0]?.data).toBe(" two spaces");
  });

  it("treats a line without a colon as a field with an empty value", () => {
    expect(parseWhole("data\n\n")).toEqual([{ event: "message", data: "", id: undefined }]);
  });

  it("splits only on the first colon", () => {
    expect(parseWhole('data: {"url":"http://x"}\n\n')[0]?.data).toBe('{"url":"http://x"}');
  });

  it("ignores unknown fields", () => {
    expect(parseWhole("foo: bar\ndata: ok\n\n")).toEqual([
      { event: "message", data: "ok", id: undefined },
    ]);
  });

  it("tracks the last event id across events and ignores ids containing NUL", () => {
    const events = parseWhole("id: 1\ndata: a\n\ndata: b\n\nid: bad\u0000\ndata: c\n\n");
    expect(events.map((event) => event.id)).toEqual(["1", "1", "1"]);
  });

  it("reports valid retry values only", () => {
    const onRetry = vi.fn();
    const parser = createSseParser({ onRetry });
    parser.push("retry: 3000\nretry: soon\nretry: 12x\n\n");
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(onRetry).toHaveBeenCalledWith(3000);
  });

  it("strips a byte order mark only at the start of the stream", () => {
    expect(parseWhole("﻿data: a\n\n")[0]?.data).toBe("a");
    const parser = createSseParser();
    parser.push("data: a\n\n");
    expect(parser.push("﻿data: b\n\n")).toEqual([]); // "﻿data" is an unknown field
  });

  it("flushes a final event that has no trailing blank line", () => {
    const parser = createSseParser();
    expect(parser.push('event: done\ndata: {"ok":true}\n')).toEqual([]);
    expect(parser.end()).toEqual([{ event: "done", data: '{"ok":true}', id: undefined }]);
  });

  it("flushes a final line that has no line ending at all", () => {
    const parser = createSseParser();
    expect(parser.push("event: done\ndata: last")).toEqual([]);
    expect(parser.end()).toEqual([{ event: "done", data: "last", id: undefined }]);
  });

  it("emits nothing for empty chunks", () => {
    const parser = createSseParser();
    expect(parser.push("")).toEqual([]);
    expect(parser.end()).toEqual([]);
  });
});

/* Chunk-boundary fuzzing ------------------------------------------------------------------- */

/** Small deterministic PRNG (mulberry32) so failures are reproducible. */
function prng(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomStream(random: () => number, newline: string): string {
  const words = ["alpha", "βeta", "日本語", "emoji 🙂", '{"k":1}', "a:b", " lead", ""];
  let stream = "";
  const count = 3 + Math.floor(random() * 6);
  for (let i = 0; i < count; i++) {
    if (random() < 0.3) stream += `: ping${newline}${newline}`;
    if (random() < 0.7) stream += `event: e${i}${newline}`;
    if (random() < 0.2) stream += `id: ${i}${newline}`;
    const lines = 1 + Math.floor(random() * 3);
    for (let line = 0; line < lines; line++) {
      stream += `data: ${words[Math.floor(random() * words.length)]}${newline}`;
    }
    stream += newline;
  }
  return stream;
}

function splitAt(text: string, cuts: number[]): string[] {
  const sorted = [...new Set(cuts)].sort((a, b) => a - b);
  const parts: string[] = [];
  let previous = 0;
  for (const cut of sorted) {
    parts.push(text.slice(previous, cut));
    previous = cut;
  }
  parts.push(text.slice(previous));
  return parts;
}

describe("createSseParser chunk-boundary fuzzing", () => {
  it.each(["\n", "\r\n", "\r"])(
    "yields identical events for every single split point (newline %j)",
    (newline) => {
      const random = prng(42);
      for (let round = 0; round < 20; round++) {
        const stream = randomStream(random, newline);
        const expected = parseWhole(stream);
        expect(expected.length).toBeGreaterThan(0);
        for (let cut = 0; cut <= stream.length; cut++) {
          expect(parseAll(splitAt(stream, [cut]))).toEqual(expected);
        }
      }
    },
  );

  it("yields identical events for random multi-way splits, including 1-char chunks", () => {
    const random = prng(7);
    for (let round = 0; round < 300; round++) {
      const newline = ["\n", "\r\n", "\r"][round % 3] ?? "\n";
      const stream = randomStream(random, newline);
      const expected = parseWhole(stream);
      const cuts = Array.from({ length: Math.floor(random() * 12) }, () =>
        Math.floor(random() * (stream.length + 1)),
      );
      expect(parseAll(splitAt(stream, cuts))).toEqual(expected);
    }
    const stream = randomStream(prng(99), "\r\n");
    expect(parseAll([...stream])).toEqual(parseWhole(stream));
  });
});
