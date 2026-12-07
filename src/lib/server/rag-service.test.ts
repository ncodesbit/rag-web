// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeCollection } from "../../../test/fixtures/contract";

const fetchMock = vi.fn<typeof fetch>();

async function loadClient() {
  vi.stubEnv("RAG_API_URL", "http://rag.test:8000/");
  vi.stubEnv("RAG_API_KEY", "secret-key");
  vi.stubGlobal("fetch", fetchMock);
  vi.resetModules(); // fresh env cache per test
  return (await import("./rag-service")).ragService;
}

const call = { requestId: "req-1" };

describe("ragService", () => {
  // Block body: a hook that returns a function (the mock) has it run as teardown.
  beforeEach(() => {
    fetchMock.mockReset();
  });

  it("sends the API key and request ID, never follows redirects, and validates the body", async () => {
    const ragService = await loadClient();
    fetchMock.mockResolvedValue(
      Response.json({ items: [makeCollection()] }, { headers: { "x-request-id": "upstream-id" } }),
    );

    const result = await ragService.listCollections(call);

    expect(result).toEqual({ data: { items: [makeCollection()] }, requestId: "upstream-id" });
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("http://rag.test:8000/v1/collections");
    expect(init?.redirect).toBe("error");
    expect(init?.headers).toMatchObject({ "x-api-key": "secret-key", "x-request-id": "req-1" });
  });

  it("encodes path parameters", async () => {
    const ragService = await loadClient();
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await ragService.deleteDocument("a/../b", call);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("http://rag.test:8000/v1/documents/a%2F..%2Fb");
  });

  it("passes contract errors through with status, code and details", async () => {
    const ragService = await loadClient();
    fetchMock.mockResolvedValue(
      Response.json(
        { error: { code: "duplicate_collection", message: "Name taken", details: null } },
        { status: 409 },
      ),
    );
    await expect(ragService.createCollection({ name: "x" }, call)).rejects.toMatchObject({
      status: 409,
      code: "duplicate_collection",
      message: "Name taken",
      requestId: "req-1",
    });
  });

  it("maps non-envelope 5xx responses to 502 bad_gateway", async () => {
    const ragService = await loadClient();
    fetchMock.mockResolvedValue(new Response("<h1>oops</h1>", { status: 500 }));
    await expect(ragService.listCollections(call)).rejects.toMatchObject({
      status: 502,
      code: "bad_gateway",
    });
  });

  it("maps connection failures to 503 upstream_unavailable", async () => {
    const ragService = await loadClient();
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    const error = await ragService.listCollections(call).catch((caught: unknown) => caught);
    // Imported after resetModules so the class identity matches the client's.
    const { ApiError } = await import("@/lib/api/errors");
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 503, code: "upstream_unavailable", requestId: "req-1" });
  });

  it("maps timeouts to 504 upstream_timeout", async () => {
    const ragService = await loadClient();
    fetchMock.mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        }),
    );
    await expect(ragService.listCollections({ ...call, timeoutMs: 20 })).rejects.toMatchObject({
      status: 504,
      code: "upstream_timeout",
    });
  });

  it("rejects responses that do not match the contract", async () => {
    const ragService = await loadClient();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    fetchMock.mockResolvedValue(Response.json({ items: [{ id: "not-a-collection" }] }));
    await expect(ragService.listCollections(call)).rejects.toMatchObject({
      status: 502,
      code: "bad_gateway",
      message: expect.stringContaining("does not match the API contract"),
    });
  });

  it("requires an event stream for streamed answers", async () => {
    const ragService = await loadClient();
    fetchMock.mockResolvedValue(Response.json({ answer: "not streamed" }));
    await expect(ragService.askStream("c", { question: "q" }, call)).rejects.toMatchObject({
      status: 502,
      code: "bad_gateway",
    });

    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as unknown;
    expect(body).toEqual({ question: "q", stream: true });
  });

  it("reports readiness for both 200 and 503", async () => {
    const ragService = await loadClient();
    fetchMock.mockResolvedValue(
      Response.json({ status: "error", checks: { database: "error" } }, { status: 503 }),
    );
    await expect(ragService.readiness(call)).resolves.toMatchObject({
      ok: false,
      data: { checks: { database: "error" } },
    });
  });
});
