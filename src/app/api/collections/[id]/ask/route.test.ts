// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { IDS, askStream, makeHit, sse } from "../../../../../../test/fixtures/contract";

const fetchMock = vi.fn<typeof fetch>();

async function loadRoute() {
  vi.stubEnv("RAG_API_URL", "http://rag.test:8000");
  vi.stubGlobal("fetch", fetchMock);
  vi.resetModules();
  return import("./route");
}

const context = { params: Promise.resolve({ id: IDS.collection }) };

function askRequest(body: unknown, init: RequestInit = {}) {
  return new Request(`http://localhost/api/collections/${IDS.collection}/ask`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-request-id": "client-req" },
    body: JSON.stringify(body),
    ...init,
  });
}

/** An upstream SSE body whose chunks are released by the test, one at a time. */
function controlledStream() {
  const encoder = new TextEncoder();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
    },
    cancel() {
      cancelled = true;
    },
  });
  return {
    stream,
    push: (text: string) => controller.enqueue(encoder.encode(text)),
    close: () => controller.close(),
    isCancelled: () => cancelled,
  };
}

describe("POST /api/collections/[id]/ask", () => {
  // Block body: a hook that returns a function (the mock) has it run as teardown.
  beforeEach(() => {
    fetchMock.mockReset();
  });

  it("passes the upstream event stream through unchanged, with streaming headers", async () => {
    const { POST } = await loadRoute();
    const body = askStream();
    fetchMock.mockResolvedValue(
      new Response(body, {
        headers: { "content-type": "text/event-stream", "x-request-id": "client-req" },
      }),
    );

    const response = await POST(askRequest({ question: "How?", k: 4 }), context);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/event-stream; charset=utf-8");
    expect(response.headers.get("cache-control")).toBe("no-cache, no-transform");
    expect(response.headers.get("x-accel-buffering")).toBe("no");
    expect(response.headers.get("x-request-id")).toBe("client-req");
    expect(await response.text()).toBe(body);

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(`http://rag.test:8000/v1/collections/${IDS.collection}/ask`);
    expect(JSON.parse(String(init?.body))).toEqual({ question: "How?", k: 4, stream: true });
    expect(init?.headers).toMatchObject({
      accept: "text/event-stream",
      "x-request-id": "client-req",
    });
  });

  it("delivers each upstream chunk before the upstream stream has finished", async () => {
    const { POST } = await loadRoute();
    const upstream = controlledStream();
    fetchMock.mockResolvedValue(
      new Response(upstream.stream, { headers: { "content-type": "text/event-stream" } }),
    );

    const response = await POST(askRequest({ question: "How?" }), context);
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();

    const first = sse("sources", { sources: [makeHit()] });
    upstream.push(first);
    expect(decoder.decode((await reader.read()).value)).toBe(first);

    const second = sse("delta", { index: 0, text: "Hi" });
    upstream.push(second);
    expect(decoder.decode((await reader.read()).value)).toBe(second);

    upstream.close();
    expect((await reader.read()).done).toBe(true);
  });

  it("aborts the upstream request when the client disconnects", async () => {
    const { POST } = await loadRoute();
    const client = new AbortController();
    let upstreamSignal: AbortSignal | undefined;
    fetchMock.mockImplementation(async (_url, init) => {
      upstreamSignal = init?.signal ?? undefined;
      return new Response(controlledStream().stream, {
        headers: { "content-type": "text/event-stream" },
      });
    });

    await POST(askRequest({ question: "How?" }, { signal: client.signal }), context);
    expect(upstreamSignal?.aborted).toBe(false);
    client.abort();
    expect(upstreamSignal?.aborted).toBe(true);
  });

  it("cancels the upstream body when the response body is cancelled", async () => {
    const { POST } = await loadRoute();
    const upstream = controlledStream();
    fetchMock.mockResolvedValue(
      new Response(upstream.stream, { headers: { "content-type": "text/event-stream" } }),
    );
    const response = await POST(askRequest({ question: "How?" }), context);
    await response.body!.cancel();
    expect(upstream.isCancelled()).toBe(true);
  });

  it("validates the request before calling rag-service", async () => {
    const { POST } = await loadRoute();
    const response = await POST(askRequest({ question: "", k: 99 }), context);
    expect(response.status).toBe(422);
    expect(response.headers.get("x-request-id")).toBe("client-req");
    expect(await response.json()).toMatchObject({ error: { code: "validation_error" } });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns 404 for malformed collection IDs without calling rag-service", async () => {
    const { POST } = await loadRoute();
    const response = await POST(askRequest({ question: "q" }), {
      params: Promise.resolve({ id: "../../admin" }),
    });
    expect(response.status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("forwards upstream errors in the contract envelope, including Retry-After", async () => {
    const { POST } = await loadRoute();
    fetchMock.mockResolvedValue(
      Response.json(
        { error: { code: "rate_limited", message: "Too many requests", details: null } },
        { status: 429, headers: { "retry-after": "12", "x-request-id": "upstream-req" } },
      ),
    );
    const response = await POST(askRequest({ question: "q" }), context);
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("12");
    expect(response.headers.get("x-request-id")).toBe("upstream-req");
    expect(await response.json()).toEqual({
      error: { code: "rate_limited", message: "Too many requests", details: null },
    });
  });
});
