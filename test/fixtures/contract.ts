import type { Citation, Collection, Job, RagDocument, SearchHit } from "@/lib/api/schemas";

/** Builders for contract payloads. IDs are fixed, valid UUIDv4 strings. */

export const IDS = {
  collection: "6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b",
  document: "0b9c8d7e-6f5a-4b3c-9d2e-1f0a9b8c7d6e",
  job: "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
  chunkA: "11111111-1111-4111-8111-111111111111",
  chunkB: "22222222-2222-4222-8222-222222222222",
  chunkC: "33333333-3333-4333-8333-333333333333",
} as const;

const TIMESTAMP = "2026-12-01T09:30:00Z";

export function makeCollection(overrides: Partial<Collection> = {}): Collection {
  return {
    id: IDS.collection,
    name: "Handbook",
    description: "Engineering handbook",
    document_count: 2,
    chunk_count: 14,
    created_at: TIMESTAMP,
    updated_at: TIMESTAMP,
    ...overrides,
  };
}

export function makeDocument(overrides: Partial<RagDocument> = {}): RagDocument {
  return {
    id: IDS.document,
    collection_id: IDS.collection,
    filename: "install.md",
    content_type: "text/markdown",
    size_bytes: 2048,
    sha256: "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
    status: "ready",
    error: null,
    chunk_count: 7,
    created_at: TIMESTAMP,
    updated_at: TIMESTAMP,
    ...overrides,
  };
}

export function makeJob(overrides: Partial<Job> = {}): Job {
  return {
    id: IDS.job,
    kind: "ingest_document",
    status: "queued",
    attempts: 0,
    max_attempts: 3,
    last_error: null,
    document_id: IDS.document,
    run_after: TIMESTAMP,
    created_at: TIMESTAMP,
    updated_at: TIMESTAMP,
    ...overrides,
  };
}

export function makeHit(overrides: Partial<SearchHit> = {}): SearchHit {
  return {
    chunk_id: IDS.chunkA,
    document_id: IDS.document,
    filename: "install.md",
    ordinal: 0,
    heading: "Install > Docker",
    text: "Run the service with Docker Compose. The API listens on port 8000.",
    score: 0.0325,
    vector_rank: 1,
    keyword_rank: 2,
    ...overrides,
  };
}

export function makeCitation(overrides: Partial<Citation> = {}): Citation {
  return {
    source_index: 0,
    chunk_id: IDS.chunkA,
    document_id: IDS.document,
    filename: "install.md",
    cited_text: "The API listens on port 8000.",
    ...overrides,
  };
}

/** One SSE message as the contract specifies: `event:` line, single-line JSON `data:`. */
export function sse(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

/** A complete, well-formed ask stream with two blocks and two citations. */
export function askStream(): string {
  return [
    sse("sources", { sources: [makeHit(), makeHit({ chunk_id: IDS.chunkB, ordinal: 1 })] }),
    ": ping\n\n",
    sse("block_start", { index: 0 }),
    sse("delta", { index: 0, text: "Use Docker Compose. " }),
    sse("block_start", { index: 1 }),
    sse("delta", { index: 1, text: "The API listens on port 8000." }),
    sse("citation", { index: 1, citation: makeCitation() }),
    sse("done", {
      provider: "anthropic",
      model: "claude-opus-5-5",
      stop_reason: "end_turn",
      usage: { input_tokens: 812, output_tokens: 64 },
    }),
  ].join("");
}

/** A ReadableStream of UTF-8 bytes that yields `chunks` one by one. */
export function byteStream(chunks: Array<string | Uint8Array>): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let index = 0;
  return new ReadableStream({
    pull(controller) {
      const chunk = chunks[index++];
      if (chunk === undefined) {
        controller.close();
        return;
      }
      controller.enqueue(typeof chunk === "string" ? encoder.encode(chunk) : chunk);
    },
  });
}
