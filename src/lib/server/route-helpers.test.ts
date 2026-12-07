// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/errors";
import { z } from "zod";
import { errorResponse, handler, parseJsonBody, resolveRequestId } from "./route-helpers";

const request = (headers: Record<string, string> = {}) =>
  new Request("http://localhost/api/x", { headers });

describe("resolveRequestId", () => {
  it("reuses a well-formed incoming ID", () => {
    expect(resolveRequestId(request({ "x-request-id": "abc-123.def" }))).toBe("abc-123.def");
  });

  it("replaces missing or suspicious IDs", () => {
    const uuid = /^[0-9a-f-]{36}$/;
    expect(resolveRequestId(request())).toMatch(uuid);
    expect(resolveRequestId(request({ "x-request-id": "bad id with spaces" }))).toMatch(uuid);
    expect(resolveRequestId(request({ "x-request-id": "x".repeat(200) }))).toMatch(uuid);
  });
});

describe("errorResponse", () => {
  it("renders ApiError as the contract envelope", async () => {
    const response = errorResponse(
      new ApiError({
        status: 409,
        code: "duplicate_document",
        message: "Exists",
        details: { document_id: "d" },
      }),
      "req-1",
    );
    expect(response.status).toBe(409);
    expect(response.headers.get("x-request-id")).toBe("req-1");
    expect(await response.json()).toEqual({
      error: { code: "duplicate_document", message: "Exists", details: { document_id: "d" } },
    });
  });

  it("hides unexpected errors behind a generic 500", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = errorResponse(new Error("database password is hunter2"), "req-2");
    expect(response.status).toBe(500);
    expect(JSON.stringify(await response.json())).not.toContain("hunter2");
  });
});

describe("handler", () => {
  it("passes the resolved request ID and converts thrown errors", async () => {
    const wrapped = handler(async (_request, _context: unknown, requestId) => {
      throw new ApiError({ status: 404, code: "not_found", message: `missing ${requestId}` });
    });
    const response = await wrapped(request({ "x-request-id": "rid" }), {});
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: { message: "missing rid" } });
  });

  it("treats any failure after the client disconnected as a closed request, not a 500", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const controller = new AbortController();
    // Next aborts with its own error class, whose name is not "AbortError".
    const reason = Object.assign(new Error("aborted"), { name: "ResponseAborted" });
    const wrapped = handler(async () => {
      controller.abort(reason);
      throw reason;
    });

    const response = await wrapped(
      new Request("http://web.test/api/x", { signal: controller.signal }),
      {},
    );
    expect(response.status).toBe(499);
    expect(consoleError).not.toHaveBeenCalled();
  });
});

describe("parseJsonBody", () => {
  const schema = z.object({ query: z.string().min(1), k: z.number().int().max(50) });
  const post = (body: string) =>
    new Request("http://localhost/api/x", {
      method: "POST",
      body,
      headers: { "content-type": "application/json" },
    });

  it("returns the parsed body", async () => {
    await expect(parseJsonBody(post('{"query":"q","k":3}'), schema)).resolves.toEqual({
      query: "q",
      k: 3,
    });
  });

  it("reports every issue on one readable line, with structured details", async () => {
    const error = await parseJsonBody(post('{"query":"","k":99}'), schema).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 422, code: "validation_error" });
    const { message, details } = error as ApiError;
    expect(message).toMatch(/^query: .+; k: .+$/);
    expect(message).not.toContain("\n");
    expect(details).toEqual([
      { path: "query", message: expect.any(String) },
      { path: "k", message: expect.any(String) },
    ]);
  });

  it("rejects a body that is not JSON", async () => {
    await expect(parseJsonBody(post("{"), schema)).rejects.toMatchObject({
      status: 422,
      message: "Request body must be valid JSON",
    });
  });
});
