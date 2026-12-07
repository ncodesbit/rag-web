// @vitest-environment node
import { describe, expect, it } from "vitest";
import { InvalidEnvironmentError, parseServerEnv } from "./env";

describe("parseServerEnv", () => {
  it("applies defaults and normalises the base URL", () => {
    expect(parseServerEnv({ RAG_API_URL: "http://rag-service:8000/" })).toEqual({
      RAG_API_URL: "http://rag-service:8000",
      RAG_API_KEY: undefined,
      RAG_API_PUBLIC_DOCS_URL: undefined,
      RAG_MAX_UPLOAD_BYTES: 20 * 1024 * 1024,
      RAG_API_TIMEOUT_MS: 30_000,
    });
  });

  it("treats empty strings as unset", () => {
    const env = parseServerEnv({
      RAG_API_URL: "http://localhost:8000",
      RAG_API_KEY: "",
      RAG_API_PUBLIC_DOCS_URL: "",
    });
    expect(env.RAG_API_KEY).toBeUndefined();
    expect(env.RAG_API_PUBLIC_DOCS_URL).toBeUndefined();
  });

  it("coerces numeric settings", () => {
    const env = parseServerEnv({
      RAG_API_URL: "https://rag.example.com",
      RAG_MAX_UPLOAD_BYTES: "1048576",
      RAG_API_TIMEOUT_MS: "5000",
    });
    expect(env.RAG_MAX_UPLOAD_BYTES).toBe(1_048_576);
    expect(env.RAG_API_TIMEOUT_MS).toBe(5000);
  });

  it("fails with a readable message naming the variable", () => {
    expect(() => parseServerEnv({})).toThrow(InvalidEnvironmentError);
    expect(() => parseServerEnv({ RAG_API_URL: "ftp://files" })).toThrow(/RAG_API_URL/);
    expect(() => parseServerEnv({ RAG_API_URL: "http://x", RAG_API_TIMEOUT_MS: "10" })).toThrow(
      /RAG_API_TIMEOUT_MS/,
    );
  });
});
