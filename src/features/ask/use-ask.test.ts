import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { IDS, askStream, makeCitation, makeHit, sse } from "../../../test/fixtures/contract";
import { useAsk } from "./use-ask";

const encoder = new TextEncoder();

/**
 * A fake fetch whose SSE body the test writes to by hand. Like a real fetch, aborting
 * the request signal errors the body with an AbortError.
 */
function fakeStreamingFetch() {
  const streams: Array<{ write: (text: string) => void; close: () => void; signal: AbortSignal }> =
    [];
  const fetchMock = vi.fn<typeof fetch>((_url, init) => {
    const signal = init?.signal ?? new AbortController().signal;
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        controller = c;
      },
    });
    signal.addEventListener("abort", () =>
      controller.error(new DOMException("aborted", "AbortError")),
    );
    streams.push({
      write: (text) => controller.enqueue(encoder.encode(text)),
      close: () => controller.close(),
      signal,
    });
    return Promise.resolve(
      new Response(body, { headers: { "content-type": "text/event-stream" } }),
    );
  });
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, streams };
}

/** Lets the hook's read loop drain whatever has been written so far. */
const flush = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

describe("useAsk", () => {
  it("streams a complete answer, split at arbitrary byte boundaries", async () => {
    const body = encoder.encode(askStream());
    const chunks = [body.slice(0, 7), body.slice(7, 150), body.slice(150, 151), body.slice(151)];
    const fetchMock = vi.fn<typeof fetch>(() =>
      Promise.resolve(
        new Response(
          new ReadableStream({
            start(controller) {
              chunks.forEach((chunk) => controller.enqueue(chunk));
              controller.close();
            },
          }),
          { headers: { "content-type": "text/event-stream" } },
        ),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() => useAsk(IDS.collection));

    await act(() => result.current.ask({ question: "Which port?", mode: "hybrid", k: 6 }));

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(`/api/collections/${IDS.collection}/ask`);
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({
      question: "Which port?",
      mode: "hybrid",
      k: 6,
    });

    const { state } = result.current;
    expect(state.status).toBe("done");
    expect(state.question).toBe("Which port?");
    expect(state.sources).toHaveLength(2);
    expect(state.blocks.map((block) => block.text)).toEqual([
      "Use Docker Compose. ",
      "The API listens on port 8000.",
    ]);
    expect(state.blocks[1]?.citations).toEqual([{ ...makeCitation(), offset: 29 }]);
    expect(state.done).toMatchObject({ provider: "anthropic", model: "claude-opus-5-5" });
  });

  it("shows text as it arrives and keeps it when the user stops", async () => {
    const { streams } = fakeStreamingFetch();
    const { result } = renderHook(() => useAsk(IDS.collection));

    let finished!: Promise<void>;
    act(() => {
      finished = result.current.ask({ question: "q" });
    });
    await flush();
    const stream = streams[0];
    stream?.write(sse("sources", { sources: [makeHit()] }) + sse("block_start", { index: 0 }));
    stream?.write(sse("delta", { index: 0, text: "Partial ans" }));
    await flush();
    expect(result.current.state.status).toBe("streaming");
    expect(result.current.state.blocks[0]?.text).toBe("Partial ans");

    await act(async () => {
      result.current.cancel();
      await finished;
    });
    expect(stream?.signal.aborted).toBe(true);
    expect(result.current.state.status).toBe("cancelled");
    expect(result.current.state.blocks[0]?.text).toBe("Partial ans");
  });

  it("reports a stream that ends without a done event as interrupted", async () => {
    const { streams } = fakeStreamingFetch();
    const { result } = renderHook(() => useAsk(IDS.collection));

    let finished!: Promise<void>;
    act(() => {
      finished = result.current.ask({ question: "q" });
    });
    await flush();
    streams[0]?.write(sse("sources", { sources: [] }));
    await act(async () => {
      streams[0]?.close();
      await finished;
    });
    expect(result.current.state.status).toBe("error");
    expect(result.current.state.error?.code).toBe("stream_interrupted");
  });

  it("aborts the previous answer when a new question is asked", async () => {
    const { streams } = fakeStreamingFetch();
    const { result } = renderHook(() => useAsk(IDS.collection));

    act(() => {
      void result.current.ask({ question: "first" });
    });
    await flush();
    act(() => {
      void result.current.ask({ question: "second" });
    });
    await flush();

    expect(streams[0]?.signal.aborted).toBe(true);
    expect(result.current.state).toMatchObject({ status: "streaming", question: "second" });

    streams[1]?.write(
      sse("sources", { sources: [] }) +
        sse("done", { provider: "extractive", model: null, stop_reason: null, usage: null }),
    );
    streams[1]?.close();
    await flush();
    expect(result.current.state).toMatchObject({ status: "done", question: "second" });
  });

  it("surfaces error envelopes from the BFF with their request ID", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(() =>
        Promise.resolve(
          Response.json(
            { error: { code: "llm_unavailable", message: "Provider is down", details: null } },
            { status: 503, headers: { "x-request-id": "req-7" } },
          ),
        ),
      ),
    );
    const { result } = renderHook(() => useAsk(IDS.collection));

    await act(() => result.current.ask({ question: "q" }));
    expect(result.current.state.status).toBe("error");
    expect(result.current.state.error).toEqual({
      code: "llm_unavailable",
      message: "Provider is down",
      requestId: "req-7",
    });
  });

  it("aborts the stream on unmount", async () => {
    const { streams } = fakeStreamingFetch();
    const { result, unmount } = renderHook(() => useAsk(IDS.collection));
    act(() => {
      void result.current.ask({ question: "q" });
    });
    await flush();
    unmount();
    expect(streams[0]?.signal.aborted).toBe(true);
  });
});
