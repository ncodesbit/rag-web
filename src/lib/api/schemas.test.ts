import { describe, expect, it } from "vitest";
import {
  makeCitation,
  makeCollection,
  makeDocument,
  makeHit,
  makeJob,
} from "../../../test/fixtures/contract";
import {
  AskEventSchemas,
  AskResponseSchema,
  CollectionListSchema,
  CollectionSchema,
  CreateCollectionInputSchema,
  DocumentSchema,
  ErrorEnvelopeSchema,
  JobSchema,
  ReadinessSchema,
  SearchRequestSchema,
  SearchResponseSchema,
  UploadResponseSchema,
} from "./schemas";

describe("contract schemas accept payloads shaped like the contract", () => {
  it.each([
    ["Collection", CollectionSchema, makeCollection()],
    ["Collection with null description", CollectionSchema, makeCollection({ description: null })],
    ["collection list", CollectionListSchema, { items: [makeCollection()] }],
    ["Document", DocumentSchema, makeDocument()],
    [
      "failed Document",
      DocumentSchema,
      makeDocument({ status: "failed", error: "Bad PDF", chunk_count: 0 }),
    ],
    ["Job", JobSchema, makeJob()],
    [
      "upload response",
      UploadResponseSchema,
      { document: makeDocument({ status: "pending" }), job: makeJob() },
    ],
    [
      "search response",
      SearchResponseSchema,
      {
        query: "docker",
        mode: "keyword",
        results: [makeHit({ vector_rank: null })],
        took_ms: 12.5,
      },
    ],
    [
      "non-streaming ask response",
      AskResponseSchema,
      {
        answer: "Use Docker.",
        blocks: [{ text: "Use Docker.", citations: [makeCitation()] }],
        sources: [makeHit()],
        provider: "anthropic",
        model: "claude-opus-5-5",
        stop_reason: "end_turn",
      },
    ],
    ["readiness", ReadinessSchema, { status: "ok", checks: { database: "ok", redis: "disabled" } }],
    [
      "error envelope",
      ErrorEnvelopeSchema,
      { error: { code: "duplicate_document", message: "Exists", details: { document_id: "x" } } },
    ],
  ] as const)("%s", (_name, schema, payload) => {
    expect(schema.safeParse(payload).success).toBe(true);
  });

  it("accepts timestamps with explicit offsets and fractional seconds", () => {
    for (const created_at of ["2026-12-01T09:30:00.123456Z", "2026-12-01T09:30:00+00:00"]) {
      expect(CollectionSchema.safeParse(makeCollection({ created_at })).success).toBe(true);
    }
  });

  it("validates every SSE event payload", () => {
    expect(AskEventSchemas.sources.safeParse({ sources: [makeHit()] }).success).toBe(true);
    expect(AskEventSchemas.citation.safeParse({ index: 0, citation: makeCitation() }).success).toBe(
      true,
    );
    expect(
      AskEventSchemas.done.safeParse({
        provider: "extractive",
        model: null,
        stop_reason: null,
        usage: null,
      }).success,
    ).toBe(true);
  });
});

describe("contract schemas reject drift", () => {
  it.each([
    ["unknown document status", DocumentSchema, makeDocument({ status: "queued" as never })],
    ["negative counts", CollectionSchema, makeCollection({ chunk_count: -1 })],
    ["non-integer counts", CollectionSchema, makeCollection({ document_count: 1.5 })],
    [
      "timestamps without a timezone",
      CollectionSchema,
      makeCollection({ created_at: "2026-12-01T09:30:00" }),
    ],
    ["malformed IDs", DocumentSchema, makeDocument({ id: "doc-1" })],
    ["unknown job kind", JobSchema, { ...makeJob(), kind: "reindex" }],
    [
      "unknown search mode",
      SearchResponseSchema,
      { query: "q", mode: "fuzzy", results: [], took_ms: 1 },
    ],
    [
      "zero ranks",
      SearchResponseSchema,
      { query: "q", mode: "hybrid", results: [makeHit({ vector_rank: 0 })], took_ms: 1 },
    ],
    ["error envelope without a code", ErrorEnvelopeSchema, { error: { message: "x" } }],
  ] as const)("%s", (_name, schema, payload) => {
    expect(schema.safeParse(payload).success).toBe(false);
  });

  it("drops unknown fields instead of failing (additive changes are compatible)", () => {
    const parsed = CollectionSchema.parse({ ...makeCollection(), owner: "someone" });
    expect(parsed).not.toHaveProperty("owner");
  });
});

describe("request schemas mirror the contract's validation rules", () => {
  it("trims names and enforces 1..100 characters", () => {
    expect(CreateCollectionInputSchema.parse({ name: "  Docs  " })).toEqual({ name: "Docs" });
    expect(CreateCollectionInputSchema.safeParse({ name: "   " }).success).toBe(false);
    expect(CreateCollectionInputSchema.safeParse({ name: "x".repeat(101) }).success).toBe(false);
    expect(
      CreateCollectionInputSchema.safeParse({ name: "x", description: "y".repeat(501) }).success,
    ).toBe(false);
  });

  it("bounds k and query length for search", () => {
    expect(SearchRequestSchema.safeParse({ query: "q", k: 50, mode: "vector" }).success).toBe(true);
    expect(SearchRequestSchema.safeParse({ query: "q", k: 51 }).success).toBe(false);
    expect(SearchRequestSchema.safeParse({ query: "" }).success).toBe(false);
    expect(SearchRequestSchema.safeParse({ query: "x".repeat(2001) }).success).toBe(false);
  });
});
