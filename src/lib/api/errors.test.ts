import { describe, expect, it } from "vitest";
import {
  ApiError,
  apiErrorFromResponse,
  describeError,
  isAbortError,
  parseRetryAfter,
} from "./errors";

describe("parseRetryAfter", () => {
  it("parses delta-seconds and HTTP dates", () => {
    const now = Date.parse("2026-12-07T10:00:00Z");
    expect(parseRetryAfter("30", now)).toBe(30);
    expect(parseRetryAfter("Mon, 07 Dec 2026 10:00:42 GMT", now)).toBe(42);
    expect(parseRetryAfter("Mon, 07 Dec 2026 09:00:00 GMT", now)).toBe(0);
  });

  it("returns null for missing or invalid values", () => {
    expect(parseRetryAfter(null)).toBeNull();
    expect(parseRetryAfter("soon")).toBeNull();
  });
});

describe("apiErrorFromResponse", () => {
  it("reads the contract error envelope, request ID and Retry-After", async () => {
    const response = Response.json(
      { error: { code: "rate_limited", message: "Slow down", details: null } },
      { status: 429, headers: { "x-request-id": "req-42", "retry-after": "7" } },
    );
    const error = await apiErrorFromResponse(response);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 429,
      code: "rate_limited",
      message: "Slow down",
      requestId: "req-42",
      retryAfterSeconds: 7,
    });
  });

  it("synthesises an error when the body is not an envelope", async () => {
    const error = await apiErrorFromResponse(
      new Response("<html>Bad gateway</html>", { status: 502 }),
      "fallback-id",
    );
    expect(error).toMatchObject({ status: 502, code: "bad_gateway", requestId: "fallback-id" });

    const clientError = await apiErrorFromResponse(new Response("nope", { status: 400 }));
    expect(clientError.code).toBe("invalid_response");
  });

  it("serialises back to the envelope", () => {
    const error = new ApiError({ status: 404, code: "not_found", message: "Gone" });
    expect(error.toEnvelope()).toEqual({
      error: { code: "not_found", message: "Gone", details: null },
    });
  });
});

describe("describeError", () => {
  it("explains BFF-level failures in product terms", () => {
    const unreachable = new ApiError({
      status: 503,
      code: "upstream_unavailable",
      message: "x",
      requestId: "req-1",
    });
    expect(describeError(unreachable)).toEqual({
      title: "rag-service is unreachable",
      message: expect.stringContaining("Check that rag-service is running"),
      requestId: "req-1",
    });
  });

  it("includes the retry delay for rate limits", () => {
    const limited = new ApiError({
      status: 429,
      code: "rate_limited",
      message: "x",
      retryAfterSeconds: 5,
    });
    expect(describeError(limited).message).toContain("5s");
  });

  it("falls back to the server's message", () => {
    const error = new ApiError({ status: 422, code: "validation_error", message: "name too long" });
    expect(describeError(error)).toMatchObject({
      title: "Request failed",
      message: "name too long",
    });
    expect(describeError(new Error("boom")).message).toBe("boom");
  });
});

describe("isAbortError", () => {
  it("recognises abort and timeout errors only", () => {
    expect(isAbortError(new DOMException("x", "AbortError"))).toBe(true);
    expect(isAbortError(new DOMException("x", "TimeoutError"))).toBe(true);
    expect(isAbortError(new Error("x"))).toBe(false);
    expect(isAbortError("AbortError")).toBe(false);
  });
});
