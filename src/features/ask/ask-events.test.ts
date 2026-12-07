import { describe, expect, it } from "vitest";
import { makeCitation, makeHit } from "../../../test/fixtures/contract";
import { StreamProtocolError, parseAskEvent } from "./ask-events";

const message = (event: string, data: unknown) => ({
  event,
  data: typeof data === "string" ? data : JSON.stringify(data),
  id: undefined,
});

describe("parseAskEvent", () => {
  it("validates and types every contract event", () => {
    expect(parseAskEvent(message("sources", { sources: [makeHit()] }))?.type).toBe("sources");
    expect(parseAskEvent(message("block_start", { index: 0 }))).toEqual({
      type: "block_start",
      data: { index: 0 },
    });
    expect(parseAskEvent(message("delta", { index: 1, text: "hi" }))?.data).toEqual({
      index: 1,
      text: "hi",
    });
    expect(parseAskEvent(message("citation", { index: 0, citation: makeCitation() }))?.type).toBe(
      "citation",
    );
    expect(
      parseAskEvent(
        message("done", { provider: "extractive", model: null, stop_reason: null, usage: null }),
      ),
    ).toEqual({
      type: "done",
      data: { provider: "extractive", model: null, stop_reason: null, usage: null },
    });
    expect(
      parseAskEvent(message("error", { code: "llm_unavailable", message: "down" }))?.type,
    ).toBe("error");
  });

  it("returns null for event names outside the contract", () => {
    expect(parseAskEvent(message("message", { anything: true }))).toBeNull();
    expect(parseAskEvent(message("heartbeat", "{}"))).toBeNull();
    expect(parseAskEvent(message("toString", "{}"))).toBeNull();
  });

  it("rejects malformed JSON", () => {
    expect(() => parseAskEvent(message("delta", "{not json"))).toThrow(StreamProtocolError);
  });

  it("rejects payloads that do not match the contract", () => {
    expect(() => parseAskEvent(message("delta", { index: -1, text: "x" }))).toThrow(
      /does not match/,
    );
    expect(() => parseAskEvent(message("block_start", { index: "0" }))).toThrow(
      StreamProtocolError,
    );
    expect(() =>
      parseAskEvent(
        message("done", { provider: "other", model: null, stop_reason: null, usage: null }),
      ),
    ).toThrow(StreamProtocolError);
  });
});
