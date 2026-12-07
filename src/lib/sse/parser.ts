/**
 * Incremental parser for `text/event-stream` (WHATWG HTML, "Server-sent events" §9.2.6).
 *
 * Feed it decoded text in arbitrarily sized chunks; it returns the events completed by
 * each chunk. It has no I/O and no framework dependency, so it runs unchanged in the
 * browser, in Node, and in unit tests.
 *
 * Handled per spec: LF, CRLF and bare CR line endings (including a CRLF split across two
 * chunks), a leading BOM, comment lines (`: ping`), multi-line `data:`, field lines
 * without a colon, the single optional space after the colon, `id` values containing NUL
 * (ignored), and non-numeric `retry` values (ignored).
 *
 * One deliberate deviation: `end()` dispatches a final event that was not followed by a
 * blank line. The spec discards it, but a proxy or a server that closes the connection
 * right after its last `data:` line would otherwise lose the terminal `done` event.
 */

export interface SseEvent {
  /** Value of the `event:` field, or `"message"` when absent. */
  event: string;
  /** All `data:` lines of the event joined with `\n`. */
  data: string;
  /** Last event ID seen on the stream at dispatch time, if any. */
  id: string | undefined;
}

export interface SseParserOptions {
  /** Called for comment lines (`:` prefix), e.g. keep-alive pings. */
  onComment?: (comment: string) => void;
  /** Called when a valid `retry:` field sets the reconnection time. */
  onRetry?: (milliseconds: number) => void;
}

export interface SseParser {
  /** Parses the next chunk of decoded text and returns any events it completed. */
  push(chunk: string): SseEvent[];
  /** Signals end of stream; flushes a trailing line and any pending event. */
  end(): SseEvent[];
}

const LF = 10;
const CR = 13;
const BOM = 0xfeff;

export function createSseParser(options: SseParserOptions = {}): SseParser {
  let partialLine = "";
  let skipLeadingLF = false;
  let atStreamStart = true;

  let eventType = "";
  let dataLines: string[] = [];
  let lastEventId: string | undefined;

  function dispatch(out: SseEvent[]): void {
    if (dataLines.length > 0) {
      out.push({ event: eventType || "message", data: dataLines.join("\n"), id: lastEventId });
    }
    eventType = "";
    dataLines = [];
  }

  function processLine(line: string, out: SseEvent[]): void {
    if (line === "") {
      dispatch(out);
      return;
    }
    if (line.charCodeAt(0) === 58 /* ":" */) {
      options.onComment?.(stripOneLeadingSpace(line.slice(1)));
      return;
    }

    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    const value = colon === -1 ? "" : stripOneLeadingSpace(line.slice(colon + 1));

    switch (field) {
      case "event":
        eventType = value;
        break;
      case "data":
        dataLines.push(value);
        break;
      case "id":
        if (!value.includes("\u0000")) lastEventId = value;
        break;
      case "retry":
        if (/^\d+$/.test(value)) options.onRetry?.(Number(value));
        break;
      default:
        // Unknown fields are ignored.
        break;
    }
  }

  return {
    push(chunk) {
      const out: SseEvent[] = [];
      let text = chunk;
      if (text.length === 0) return out;

      if (atStreamStart) {
        atStreamStart = false;
        if (text.charCodeAt(0) === BOM) text = text.slice(1);
      }
      if (skipLeadingLF) {
        skipLeadingLF = false;
        if (text.charCodeAt(0) === LF) text = text.slice(1);
      }

      let lineStart = 0;
      for (let i = 0; i < text.length; i++) {
        const code = text.charCodeAt(i);
        if (code !== LF && code !== CR) continue;

        processLine(partialLine + text.slice(lineStart, i), out);
        partialLine = "";

        if (code === CR) {
          if (i + 1 < text.length) {
            if (text.charCodeAt(i + 1) === LF) i++;
          } else {
            // The LF of a CRLF pair may arrive in the next chunk.
            skipLeadingLF = true;
          }
        }
        lineStart = i + 1;
      }
      partialLine += text.slice(lineStart);
      return out;
    },

    end() {
      const out: SseEvent[] = [];
      if (partialLine.length > 0) {
        processLine(partialLine, out);
        partialLine = "";
      }
      dispatch(out);
      skipLeadingLF = false;
      return out;
    },
  };
}

function stripOneLeadingSpace(value: string): string {
  return value.charCodeAt(0) === 32 ? value.slice(1) : value;
}
