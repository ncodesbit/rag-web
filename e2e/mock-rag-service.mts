/**
 * In-memory mock of rag-service (API contract v1) for local development and e2e tests.
 *
 *   node e2e/mock-rag-service.mts          (Node >= 24 runs TypeScript by stripping types)
 *
 * It depends only on Node built-ins and deliberately does not import anything from
 * `src/`, so it is an independent second implementation of the contract.
 *
 * Environment:
 *   MOCK_PORT             port to listen on (default 8000)
 *   MOCK_API_KEY          when set, every /v1 request must send a matching X-API-Key
 *   MOCK_SEED=1           preload a "Web platform notes" collection from e2e/fixtures
 *   MOCK_INGEST_MS        time for a document to go pending -> processing -> ready (default 3000)
 *   MOCK_STREAM_DELAY_MS  delay between streamed answer deltas (default 35)
 *   MOCK_LOG=1            log one line per request
 *
 * Retrieval is a toy: BM25-style keyword scoring, hashed character-trigram "embeddings"
 * for vector search, and reciprocal rank fusion (k = 60) for hybrid. The answer
 * "generator" stitches together the best-matching sentence of each top source and cites
 * it; it is not a language model.
 *
 * Deterministic triggers (for tests and demos):
 *   - a filename containing "corrupt" fails ingestion after 3 attempts
 *   - .pdf uploads fail ingestion (the mock cannot extract PDF text)
 *   - a question containing "refuse" ends with stop_reason "refusal"
 *   - a question containing "[error]" emits an `error` event mid-stream
 *
 * Test controls (not part of the contract):
 *   POST /__mock/reset                      clear all data and settings
 *   POST /__mock/fault   {"mode": "none" | "error" | "drop"}
 *                        error: /v1 and /readyz answer 503; drop: connections are destroyed
 *   POST /__mock/config  {"provider"?: "anthropic" | "extractive", "stream_delay_ms"?: n, "ingest_ms"?: n}
 *   GET  /__mock/stats   counters, including how many answer streams the client aborted
 */
import { createHash, randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

/* ------------------------------------------------------------------------------------------------
 * Contract types
 * --------------------------------------------------------------------------------------------- */

type DocumentStatus = "pending" | "processing" | "ready" | "failed";
type JobStatus = "queued" | "running" | "succeeded" | "failed";
type SearchMode = "hybrid" | "vector" | "keyword";
type Provider = "anthropic" | "extractive";

interface Collection {
  id: string;
  name: string;
  description: string | null;
  document_count: number;
  chunk_count: number;
  created_at: string;
  updated_at: string;
}

interface Doc {
  id: string;
  collection_id: string;
  filename: string;
  content_type: string;
  size_bytes: number;
  sha256: string;
  status: DocumentStatus;
  error: string | null;
  chunk_count: number;
  created_at: string;
  updated_at: string;
}

interface Job {
  id: string;
  kind: "ingest_document";
  status: JobStatus;
  attempts: number;
  max_attempts: number;
  last_error: string | null;
  document_id: string | null;
  run_after: string;
  created_at: string;
  updated_at: string;
}

interface SearchHit {
  chunk_id: string;
  document_id: string;
  filename: string;
  ordinal: number;
  heading: string | null;
  text: string;
  score: number;
  vector_rank: number | null;
  keyword_rank: number | null;
}

interface Citation {
  source_index: number;
  chunk_id: string;
  document_id: string;
  filename: string;
  cited_text: string;
}

interface Chunk {
  id: string;
  documentId: string;
  collectionId: string;
  filename: string;
  ordinal: number;
  heading: string | null;
  text: string;
  terms: Map<string, number>;
  length: number;
  embedding: Float64Array;
}

/* ------------------------------------------------------------------------------------------------
 * Configuration and state
 * --------------------------------------------------------------------------------------------- */

const PORT = Number(process.env.MOCK_PORT ?? 8000);
const API_KEY = process.env.MOCK_API_KEY || null;
const LOG = process.env.MOCK_LOG === "1";
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const MAX_ATTEMPTS = 3;
const MODEL = "mock-model";
const NO_HITS_ANSWER = "I couldn't find anything relevant to that in this collection.";

const defaults = {
  provider: "anthropic" as Provider,
  ingestMs: Number(process.env.MOCK_INGEST_MS ?? 3000),
  streamDelayMs: Number(process.env.MOCK_STREAM_DELAY_MS ?? 35),
};

const state = {
  collections: new Map<string, Collection>(),
  documents: new Map<string, Doc>(),
  jobs: new Map<string, Job>(),
  chunks: new Map<string, Chunk[]>(), // by document id
  timers: new Set<ReturnType<typeof setTimeout>>(),
  fault: "none" as "none" | "error" | "drop",
  config: { ...defaults },
  stats: { requests: 0, uploads: 0, asks_started: 0, asks_completed: 0, asks_aborted: 0 },
};

function resetState() {
  for (const timer of state.timers) clearTimeout(timer);
  state.timers.clear();
  state.collections.clear();
  state.documents.clear();
  state.jobs.clear();
  state.chunks.clear();
  state.fault = "none";
  state.config = { ...defaults };
  state.stats = { requests: 0, uploads: 0, asks_started: 0, asks_completed: 0, asks_aborted: 0 };
}

const now = () => new Date().toISOString();

function later(ms: number, fn: () => void) {
  const timer = setTimeout(() => {
    state.timers.delete(timer);
    fn();
  }, ms);
  state.timers.add(timer);
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/* ------------------------------------------------------------------------------------------------
 * HTTP helpers
 * --------------------------------------------------------------------------------------------- */

class HttpError extends Error {
  status: number;
  code: string;
  details: unknown;
  constructor(status: number, code: string, message: string, details: unknown = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json",
    "content-length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

function sendError(res: ServerResponse, error: HttpError) {
  sendJson(res, error.status, {
    error: { code: error.code, message: error.message, details: error.details },
  });
}

async function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = chunk as Buffer;
    size += buffer.length;
    if (size > limit) {
      throw new HttpError(413, "payload_too_large", "Upload exceeds MAX_UPLOAD_BYTES");
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const body = await readBody(req, 1024 * 1024);
  try {
    const parsed: unknown = JSON.parse(body.toString("utf8") || "{}");
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // fall through
  }
  throw new HttpError(422, "validation_error", "Body must be a JSON object");
}

function invalid(field: string, message: string): never {
  throw new HttpError(422, "validation_error", `${field}: ${message}`, [
    { loc: ["body", field], msg: message },
  ]);
}

function stringField(
  body: Record<string, unknown>,
  field: string,
  min: number,
  max: number,
): string {
  const value = body[field];
  if (typeof value !== "string") invalid(field, "must be a string");
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) {
    invalid(field, `length must be between ${min} and ${max}`);
  }
  return trimmed;
}

function intField(
  body: Record<string, unknown>,
  field: string,
  min: number,
  max: number,
  fallback: number,
) {
  const value = body[field];
  if (value === undefined || value === null) return fallback;
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    invalid(field, `must be an integer between ${min} and ${max}`);
  }
  return value;
}

function modeField(body: Record<string, unknown>): SearchMode {
  const value = body.mode ?? "hybrid";
  if (value !== "hybrid" && value !== "vector" && value !== "keyword") {
    invalid("mode", "must be one of hybrid, vector, keyword");
  }
  return value;
}

/* ------------------------------------------------------------------------------------------------
 * Text processing and retrieval
 * --------------------------------------------------------------------------------------------- */

const STOPWORDS = new Set(
  "a an and are as at be but by can do does for from has have how i if in into is it its of on or so such that the their them then there these this to was what when where which who why will with you your".split(
    " ",
  ),
);

function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter(
    (term) => term.length > 1 && !STOPWORDS.has(term),
  );
}

const DIMENSIONS = 512;

function fnv1a(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Hashed bag of character trigrams and words, L2-normalised. Stands in for an embedding. */
function embed(text: string): Float64Array {
  const vector = new Float64Array(DIMENSIONS);
  const add = (feature: string, weight: number) => {
    const slot = fnv1a(feature) % DIMENSIONS;
    vector[slot] = (vector[slot] ?? 0) + weight;
  };
  for (const word of tokenize(text)) {
    add(`w:${word}`, 1);
    const padded = ` ${word} `;
    for (let i = 0; i + 3 <= padded.length; i++) add(padded.slice(i, i + 3), 0.5);
  }
  let norm = 0;
  for (const value of vector) norm += value * value;
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < vector.length; i++) vector[i] = (vector[i] ?? 0) / norm;
  return vector;
}

function cosine(a: Float64Array, b: Float64Array): number {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += (a[i] ?? 0) * (b[i] ?? 0);
  return dot;
}

function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(
      /<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi,
      (_, level: string, title: string) => `\n\n${"#".repeat(Number(level))} ${title}\n\n`,
    )
    .replace(/<\/(p|div|li|section|article)>/gi, "\n\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

/** Markdown-aware chunking: paragraphs grouped under their heading path, ~700 chars each. */
function chunkText(text: string): Array<{ heading: string | null; text: string }> {
  const chunks: Array<{ heading: string | null; text: string }> = [];
  const headings: string[] = [];
  let paragraph: string[] = [];
  let current: string[] = [];

  const headingPath = () =>
    headings.filter(Boolean).length > 0 ? headings.filter(Boolean).join(" > ") : null;
  const flushChunk = () => {
    if (current.length > 0) chunks.push({ heading: headingPath(), text: current.join("\n\n") });
    current = [];
  };
  const flushParagraph = () => {
    const value = paragraph.join(" ").trim();
    paragraph = [];
    if (!value) return;
    if (current.join("\n\n").length + value.length > 700) flushChunk();
    current.push(value);
  };

  for (const line of text.split(/\r\n|\r|\n/)) {
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      flushParagraph();
      flushChunk();
      const level = heading[1]?.length ?? 1;
      headings.length = level - 1;
      headings[level - 1] = (heading[2] ?? "").trim();
    } else if (line.trim() === "") {
      flushParagraph();
    } else {
      paragraph.push(line.trim());
    }
  }
  flushParagraph();
  flushChunk();
  return chunks;
}

function readyChunks(collectionId: string): Chunk[] {
  const result: Chunk[] = [];
  for (const doc of state.documents.values()) {
    if (doc.collection_id === collectionId && doc.status === "ready") {
      result.push(...(state.chunks.get(doc.id) ?? []));
    }
  }
  return result;
}

function keywordRanking(chunks: Chunk[], query: string): Array<{ chunk: Chunk; score: number }> {
  const terms = [...new Set(tokenize(query))];
  if (terms.length === 0 || chunks.length === 0) return [];
  const averageLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0) / chunks.length;
  const scored = chunks.map((chunk) => {
    let score = 0;
    for (const term of terms) {
      const tf = chunk.terms.get(term) ?? 0;
      if (tf === 0) continue;
      const df = chunks.filter((other) => other.terms.has(term)).length;
      const idf = Math.log(1 + (chunks.length - df + 0.5) / (df + 0.5));
      score += (idf * tf * 2.2) / (tf + 1.2 * (0.25 + 0.75 * (chunk.length / averageLength)));
    }
    return { chunk, score: score / 10 };
  });
  return scored.filter((entry) => entry.score > 0).sort((a, b) => b.score - a.score);
}

function vectorRanking(chunks: Chunk[], query: string): Array<{ chunk: Chunk; score: number }> {
  const queryVector = embed(query);
  return chunks
    .map((chunk) => ({ chunk, score: cosine(queryVector, chunk.embedding) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);
}

function toHit(
  chunk: Chunk,
  score: number,
  vectorRank: number | null,
  keywordRank: number | null,
): SearchHit {
  return {
    chunk_id: chunk.id,
    document_id: chunk.documentId,
    filename: chunk.filename,
    ordinal: chunk.ordinal,
    heading: chunk.heading,
    text: chunk.text,
    score: Number(score.toFixed(6)),
    vector_rank: vectorRank,
    keyword_rank: keywordRank,
  };
}

const RRF_K = 60;
const FUSION_DEPTH = 50;

function search(collectionId: string, query: string, mode: SearchMode, k: number): SearchHit[] {
  const chunks = readyChunks(collectionId);
  if (mode === "keyword") {
    return keywordRanking(chunks, query)
      .slice(0, k)
      .map((entry, index) => toHit(entry.chunk, entry.score, null, index + 1));
  }
  if (mode === "vector") {
    return vectorRanking(chunks, query)
      .slice(0, k)
      .map((entry, index) => toHit(entry.chunk, entry.score, index + 1, null));
  }

  const keyword = keywordRanking(chunks, query).slice(0, FUSION_DEPTH);
  const vector = vectorRanking(chunks, query).slice(0, FUSION_DEPTH);
  const fused = new Map<
    string,
    { chunk: Chunk; score: number; vectorRank: number | null; keywordRank: number | null }
  >();
  vector.forEach((entry, index) => {
    fused.set(entry.chunk.id, {
      chunk: entry.chunk,
      score: 1 / (RRF_K + index + 1),
      vectorRank: index + 1,
      keywordRank: null,
    });
  });
  keyword.forEach((entry, index) => {
    const existing = fused.get(entry.chunk.id);
    const contribution = 1 / (RRF_K + index + 1);
    if (existing) {
      existing.score += contribution;
      existing.keywordRank = index + 1;
    } else {
      fused.set(entry.chunk.id, {
        chunk: entry.chunk,
        score: contribution,
        vectorRank: null,
        keywordRank: index + 1,
      });
    }
  });
  return [...fused.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .map((entry) => toHit(entry.chunk, entry.score, entry.vectorRank, entry.keywordRank));
}

/** Hybrid hits that clear a relevance bar; an empty result triggers the "nothing found" answer. */
function retrieveForAnswer(collectionId: string, question: string, k: number): SearchHit[] {
  const queryVector = embed(question);
  return search(collectionId, question, "hybrid", k).filter((hit) => {
    if (hit.keyword_rank !== null) return true;
    const chunk = state.chunks
      .get(hit.document_id)
      ?.find((candidate) => candidate.id === hit.chunk_id);
    return chunk ? cosine(queryVector, chunk.embedding) >= 0.3 : false;
  });
}

function bestSentence(text: string, question: string): string {
  const terms = new Set(tokenize(question));
  const sentences = text.match(/[^.!?]+[.!?]+(?=\s|$)/g)?.map((sentence) => sentence.trim()) ?? [
    text.trim(),
  ];
  let best = sentences[0] ?? text;
  let bestScore = -1;
  for (const sentence of sentences) {
    const score = tokenize(sentence).filter((term) => terms.has(term)).length;
    if (score > bestScore) {
      best = sentence;
      bestScore = score;
    }
  }
  return best;
}

/* ------------------------------------------------------------------------------------------------
 * Resources
 * --------------------------------------------------------------------------------------------- */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function collectionView(collection: Collection): Collection {
  let documentCount = 0;
  let chunkCount = 0;
  for (const doc of state.documents.values()) {
    if (doc.collection_id !== collection.id) continue;
    documentCount += 1;
    if (doc.status === "ready") chunkCount += doc.chunk_count;
  }
  return { ...collection, document_count: documentCount, chunk_count: chunkCount };
}

function getCollection(id: string): Collection {
  const collection = UUID.test(id) ? state.collections.get(id) : undefined;
  if (!collection) throw new HttpError(404, "not_found", "Collection not found");
  return collection;
}

function createCollection(name: string, description: string | null): Collection {
  for (const existing of state.collections.values()) {
    if (existing.name === name) {
      throw new HttpError(
        409,
        "duplicate_collection",
        "A collection with this name already exists",
      );
    }
  }
  const timestamp = now();
  const collection: Collection = {
    id: randomUUID(),
    name,
    description,
    document_count: 0,
    chunk_count: 0,
    created_at: timestamp,
    updated_at: timestamp,
  };
  state.collections.set(collection.id, collection);
  return collection;
}

function touch(collectionId: string) {
  const collection = state.collections.get(collectionId);
  if (collection) collection.updated_at = now();
}

const EXTENSIONS: Record<string, string> = {
  ".txt": "text/plain",
  ".md": "text/markdown",
  ".markdown": "text/markdown",
  ".pdf": "application/pdf",
  ".html": "text/html",
  ".htm": "text/html",
};

function indexDocument(doc: Doc, content: Buffer): number {
  const raw = content.toString("utf8");
  const text = doc.content_type === "text/html" ? htmlToText(raw) : raw;
  const chunks = chunkText(text).map((chunk, ordinal) => {
    const terms = new Map<string, number>();
    const tokens = tokenize(`${chunk.heading ?? ""} ${chunk.text}`);
    for (const term of tokens) terms.set(term, (terms.get(term) ?? 0) + 1);
    return {
      id: randomUUID(),
      documentId: doc.id,
      collectionId: doc.collection_id,
      filename: doc.filename,
      ordinal,
      heading: chunk.heading,
      text: chunk.text,
      terms,
      length: Math.max(tokens.length, 1),
      embedding: embed(`${chunk.heading ?? ""} ${chunk.text}`),
    } satisfies Chunk;
  });
  state.chunks.set(doc.id, chunks);
  return chunks.length;
}

function failureReason(doc: Doc, content: Buffer): string | null {
  if (doc.filename.toLowerCase().includes("corrupt"))
    return "Could not extract any text from the file";
  if (doc.content_type === "application/pdf")
    return "The mock service cannot extract text from PDF files";
  if (content.toString("utf8").trim() === "") return "The file contains no text";
  return null;
}

/** pending -> processing -> ready/failed, with retries on failure. */
function scheduleIngestion(doc: Doc, job: Job, content: Buffer) {
  const total = state.config.ingestMs;
  const update = (patch: Partial<Doc>, jobPatch: Partial<Job>) => {
    if (!state.documents.has(doc.id)) return false;
    Object.assign(doc, patch, { updated_at: now() });
    Object.assign(job, jobPatch, { updated_at: now() });
    touch(doc.collection_id);
    return true;
  };

  later(total * 0.3, () => {
    update({ status: "processing" }, { status: "running", attempts: 1 });
  });

  const reason = failureReason(doc, content);
  if (reason) {
    for (let attempt = 2; attempt <= MAX_ATTEMPTS; attempt++) {
      later(total * (0.3 + (0.7 * (attempt - 1)) / MAX_ATTEMPTS), () => {
        update({}, { attempts: attempt, last_error: reason });
      });
    }
    later(total, () => {
      update(
        { status: "failed", error: reason },
        { status: "failed", attempts: MAX_ATTEMPTS, last_error: reason },
      );
    });
    return;
  }

  later(total, () => {
    if (!state.documents.has(doc.id)) return;
    const count = indexDocument(doc, content);
    update({ status: "ready", chunk_count: count }, { status: "succeeded" });
  });
}

function parseMultipart(
  body: Buffer,
  contentType: string,
): { filename: string; type: string; data: Buffer } {
  const boundary = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType);
  const marker = boundary?.[1] ?? boundary?.[2];
  if (!marker) throw new HttpError(422, "validation_error", "Missing multipart boundary");

  const delimiter = Buffer.from(`--${marker}`);
  let position = body.indexOf(delimiter);
  while (position !== -1) {
    const start = position + delimiter.length + 2; // skip CRLF
    const next = body.indexOf(delimiter, start);
    if (next === -1) break;
    const part = body.subarray(start, next - 2); // drop CRLF before the delimiter
    const headerEnd = part.indexOf("\r\n\r\n");
    if (headerEnd !== -1) {
      const headers = part.subarray(0, headerEnd).toString("utf8");
      const name = /name="([^"]*)"/i.exec(headers)?.[1];
      const filename = /filename="([^"]*)"/i.exec(headers)?.[1];
      if (name === "file" && filename !== undefined) {
        const type =
          /content-type:\s*([^\r\n;]+)/i.exec(headers)?.[1]?.trim() ?? "application/octet-stream";
        return { filename, type, data: part.subarray(headerEnd + 4) };
      }
    }
    position = next;
  }
  throw new HttpError(422, "validation_error", "file: field required", [
    { loc: ["body", "file"], msg: "Field required" },
  ]);
}

async function uploadDocument(req: IncomingMessage, collectionId: string) {
  getCollection(collectionId);
  const contentType = req.headers["content-type"] ?? "";
  if (!contentType.toLowerCase().startsWith("multipart/form-data")) {
    throw new HttpError(415, "unsupported_media_type", "Expected multipart/form-data");
  }
  const body = await readBody(req, MAX_UPLOAD_BYTES + 64 * 1024);
  const file = parseMultipart(body, contentType);

  const dot = file.filename.lastIndexOf(".");
  const extension = dot > 0 ? file.filename.slice(dot).toLowerCase() : "";
  const byExtension = EXTENSIONS[extension];
  const byType = Object.values(EXTENSIONS).includes(file.type) ? file.type : undefined;
  const resolvedType = byExtension ?? byType;
  if (!resolvedType) {
    throw new HttpError(
      415,
      "unsupported_media_type",
      `Unsupported file type: ${extension || file.type}`,
    );
  }
  if (file.data.length > MAX_UPLOAD_BYTES) {
    throw new HttpError(413, "payload_too_large", "Upload exceeds MAX_UPLOAD_BYTES");
  }

  const sha256 = createHash("sha256").update(file.data).digest("hex");
  for (const existing of state.documents.values()) {
    if (existing.collection_id === collectionId && existing.sha256 === sha256) {
      throw new HttpError(409, "duplicate_document", "This file is already in the collection", {
        document_id: existing.id,
      });
    }
  }

  const timestamp = now();
  const doc: Doc = {
    id: randomUUID(),
    collection_id: collectionId,
    filename: file.filename,
    content_type: resolvedType,
    size_bytes: file.data.length,
    sha256,
    status: "pending",
    error: null,
    chunk_count: 0,
    created_at: timestamp,
    updated_at: timestamp,
  };
  const job: Job = {
    id: randomUUID(),
    kind: "ingest_document",
    status: "queued",
    attempts: 0,
    max_attempts: MAX_ATTEMPTS,
    last_error: null,
    document_id: doc.id,
    run_after: timestamp,
    created_at: timestamp,
    updated_at: timestamp,
  };
  state.documents.set(doc.id, doc);
  state.jobs.set(job.id, job);
  state.stats.uploads += 1;
  touch(collectionId);
  scheduleIngestion(doc, job, file.data);
  return { document: doc, job };
}

function deleteDocument(id: string) {
  const doc = UUID.test(id) ? state.documents.get(id) : undefined;
  if (!doc) throw new HttpError(404, "not_found", "Document not found");
  state.documents.delete(id);
  state.chunks.delete(id);
  for (const job of state.jobs.values()) {
    if (job.document_id === id) job.document_id = null;
  }
  touch(doc.collection_id);
}

function deleteCollection(id: string) {
  getCollection(id);
  for (const doc of [...state.documents.values()]) {
    if (doc.collection_id !== id) continue;
    state.documents.delete(doc.id);
    state.chunks.delete(doc.id);
    for (const [jobId, job] of state.jobs) {
      if (job.document_id === doc.id) state.jobs.delete(jobId);
    }
  }
  state.collections.delete(id);
}

/* ------------------------------------------------------------------------------------------------
 * Ask
 * --------------------------------------------------------------------------------------------- */

interface PlannedBlock {
  text: string;
  citation: Citation | null;
}

interface AnswerPlan {
  sources: SearchHit[];
  blocks: PlannedBlock[];
  provider: Provider;
  model: string | null;
  stopReason: string | null;
  failMidStream: boolean;
}

function planAnswer(collectionId: string, question: string, k: number): AnswerPlan {
  const provider = state.config.provider;
  const model = provider === "anthropic" ? MODEL : null;
  const sources = retrieveForAnswer(collectionId, question, k);
  const failMidStream = question.includes("[error]");

  if (sources.length === 0) {
    return {
      sources,
      blocks: [{ text: NO_HITS_ANSWER, citation: null }],
      provider,
      model: null,
      stopReason: null,
      failMidStream,
    };
  }
  if (provider === "anthropic" && /refuse/i.test(question)) {
    return {
      sources,
      blocks: [{ text: "I can't help with that request.", citation: null }],
      provider,
      model,
      stopReason: "refusal",
      failMidStream,
    };
  }

  const top = sources.slice(0, 3);
  const blocks: PlannedBlock[] = top.map((source, index) => {
    const citedText = provider === "extractive" ? source.text : bestSentence(source.text, question);
    const separator = provider === "extractive" ? "\n\n" : " ";
    return {
      text: index < top.length - 1 ? `${citedText}${separator}` : citedText,
      citation: {
        source_index: index,
        chunk_id: source.chunk_id,
        document_id: source.document_id,
        filename: source.filename,
        cited_text: citedText,
      },
    };
  });
  return {
    sources,
    blocks,
    provider,
    model,
    stopReason: provider === "anthropic" ? "end_turn" : null,
    failMidStream,
  };
}

const approxTokens = (text: string) => Math.ceil(text.split(/\s+/).filter(Boolean).length * 1.3);

function usageFor(question: string, plan: AnswerPlan) {
  // No usage when no model was called (extractive mode, or nothing was retrieved).
  if (plan.provider !== "anthropic" || plan.sources.length === 0) return null;
  return {
    input_tokens:
      approxTokens(question) +
      plan.sources.reduce((sum, hit) => sum + approxTokens(hit.text), 0) +
      120,
    output_tokens: plan.blocks.reduce((sum, block) => sum + approxTokens(block.text), 0),
  };
}

/** Splits text into small runs of words, keeping whitespace, like LLM token deltas. */
function deltas(text: string): string[] {
  const pieces = text.match(/\S+\s*|\s+/g) ?? [];
  const result: string[] = [];
  for (let i = 0; i < pieces.length; i += 3) result.push(pieces.slice(i, i + 3).join(""));
  return result;
}

async function streamAnswer(
  req: IncomingMessage,
  res: ServerResponse,
  question: string,
  plan: AnswerPlan,
) {
  state.stats.asks_started += 1;
  let closed = false;
  res.on("close", () => {
    if (!res.writableFinished) {
      closed = true;
      state.stats.asks_aborted += 1;
    }
  });

  res.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-cache",
    connection: "keep-alive",
  });
  res.flushHeaders();

  const delay = () => sleep(state.config.streamDelayMs);
  const send = async (event: string, data: unknown, split = false) => {
    if (closed) return;
    const message = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    if (split) {
      // Deliberately split one message across two writes to exercise chunk handling.
      const cut = Math.floor(message.length / 2);
      res.write(message.slice(0, cut));
      await sleep(5);
      if (!closed) res.write(message.slice(cut));
    } else {
      res.write(message);
    }
  };

  await sleep(150); // retrieval latency
  await send("sources", { sources: plan.sources });
  if (!closed) res.write(": ping\n\n");
  await sleep(250); // time to first token

  for (const [index, block] of plan.blocks.entries()) {
    if (closed) return;
    await send("block_start", { index });
    for (const [position, text] of deltas(block.text).entries()) {
      if (closed) return;
      await delay();
      await send("delta", { index, text }, position % 4 === 1);
      if (plan.failMidStream && index === 0 && position === 2) {
        await send("error", {
          code: "llm_unavailable",
          message: "The language model is temporarily unavailable.",
        });
        res.end();
        return;
      }
    }
    if (block.citation) {
      await delay();
      await send("citation", { index, citation: block.citation });
    }
  }

  await send("done", {
    provider: plan.provider,
    model: plan.model,
    stop_reason: plan.stopReason,
    usage: usageFor(question, plan),
  });
  if (!closed) {
    state.stats.asks_completed += 1;
    res.end();
  }
}

/* ------------------------------------------------------------------------------------------------
 * Routing
 * --------------------------------------------------------------------------------------------- */

async function route(req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
  const method = req.method ?? "GET";
  let match: RegExpExecArray | null;

  if (path === "/healthz" && method === "GET") return sendJson(res, 200, { status: "ok" });
  if (path === "/readyz" && method === "GET") {
    return sendJson(res, 200, { status: "ok", checks: { database: "ok", redis: "disabled" } });
  }

  if (path === "/v1/collections") {
    if (method === "GET") {
      const items = [...state.collections.values()]
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .map(collectionView);
      return sendJson(res, 200, { items });
    }
    if (method === "POST") {
      const body = await readJson(req);
      const name = stringField(body, "name", 1, 100);
      const description =
        body.description === undefined || body.description === null
          ? null
          : stringField(body, "description", 0, 500) || null;
      return sendJson(res, 201, collectionView(createCollection(name, description)));
    }
  }

  if ((match = /^\/v1\/collections\/([^/]+)$/.exec(path))) {
    const id = match[1] ?? "";
    if (method === "GET") return sendJson(res, 200, collectionView(getCollection(id)));
    if (method === "DELETE") {
      deleteCollection(id);
      res.writeHead(204).end();
      return;
    }
  }

  if ((match = /^\/v1\/collections\/([^/]+)\/documents$/.exec(path))) {
    const id = match[1] ?? "";
    if (method === "GET") {
      getCollection(id);
      const items = [...state.documents.values()]
        .filter((doc) => doc.collection_id === id)
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      return sendJson(res, 200, { items });
    }
    if (method === "POST") return sendJson(res, 202, await uploadDocument(req, id));
  }

  if ((match = /^\/v1\/documents\/([^/]+)$/.exec(path))) {
    const id = match[1] ?? "";
    if (method === "GET") {
      const doc = UUID.test(id) ? state.documents.get(id) : undefined;
      if (!doc) throw new HttpError(404, "not_found", "Document not found");
      return sendJson(res, 200, doc);
    }
    if (method === "DELETE") {
      deleteDocument(id);
      res.writeHead(204).end();
      return;
    }
  }

  if ((match = /^\/v1\/jobs\/([^/]+)$/.exec(path)) && method === "GET") {
    const id = match[1] ?? "";
    const job = UUID.test(id) ? state.jobs.get(id) : undefined;
    if (!job) throw new HttpError(404, "not_found", "Job not found");
    return sendJson(res, 200, job);
  }

  if ((match = /^\/v1\/collections\/([^/]+)\/search$/.exec(path)) && method === "POST") {
    const id = match[1] ?? "";
    getCollection(id);
    const body = await readJson(req);
    const query = stringField(body, "query", 1, 2000);
    const k = intField(body, "k", 1, 50, 8);
    const mode = modeField(body);
    const started = performance.now();
    const results = search(id, query, mode, k);
    await sleep(mode === "vector" ? 40 : mode === "hybrid" ? 60 : 20);
    return sendJson(res, 200, {
      query,
      mode,
      results,
      took_ms: Number((performance.now() - started).toFixed(1)),
    });
  }

  if ((match = /^\/v1\/collections\/([^/]+)\/ask$/.exec(path)) && method === "POST") {
    const id = match[1] ?? "";
    getCollection(id);
    const body = await readJson(req);
    const question = stringField(body, "question", 1, 2000);
    const k = intField(body, "k", 1, 20, 6);
    modeField(body);
    const plan = planAnswer(id, question, k);

    if (body.stream === true) return streamAnswer(req, res, question, plan);

    const blocks = plan.blocks.map((block) => ({
      text: block.text,
      citations: block.citation ? [block.citation] : [],
    }));
    return sendJson(res, 200, {
      answer: blocks.map((block) => block.text).join(""),
      blocks,
      sources: plan.sources,
      provider: plan.provider,
      model: plan.model,
      stop_reason: plan.stopReason,
    });
  }

  throw new HttpError(404, "not_found", `No route for ${method} ${path}`);
}

async function controls(req: IncomingMessage, res: ServerResponse, path: string) {
  if (path === "/__mock/stats") return sendJson(res, 200, state.stats);
  if (path === "/__mock/reset" && req.method === "POST") {
    resetState();
    return sendJson(res, 200, { ok: true });
  }
  if (path === "/__mock/fault" && req.method === "POST") {
    const body = await readJson(req);
    const mode = body.mode;
    if (mode !== "none" && mode !== "error" && mode !== "drop")
      invalid("mode", "must be none, error or drop");
    state.fault = mode;
    return sendJson(res, 200, { fault: state.fault });
  }
  if (path === "/__mock/config" && req.method === "POST") {
    const body = await readJson(req);
    if (body.provider === "anthropic" || body.provider === "extractive")
      state.config.provider = body.provider;
    if (typeof body.stream_delay_ms === "number") state.config.streamDelayMs = body.stream_delay_ms;
    if (typeof body.ingest_ms === "number") state.config.ingestMs = body.ingest_ms;
    return sendJson(res, 200, state.config);
  }
  throw new HttpError(404, "not_found", "Unknown mock control");
}

const server = createServer((req, res) => {
  const started = performance.now();
  const url = new URL(req.url ?? "/", "http://mock");
  const path = url.pathname;
  const requestId = (req.headers["x-request-id"] as string | undefined) ?? randomUUID();
  res.setHeader("x-request-id", requestId);
  state.stats.requests += 1;

  if (LOG) {
    res.on("finish", () => {
      console.log(
        `[mock] ${req.method} ${path} ${res.statusCode} ${(performance.now() - started).toFixed(0)}ms`,
      );
    });
  }

  const handle = async () => {
    if (path.startsWith("/__mock/")) return controls(req, res, path);

    const faultable = path.startsWith("/v1/") || path === "/readyz";
    if (faultable && state.fault === "drop") {
      req.socket.destroy();
      return;
    }
    if (faultable && state.fault === "error") {
      if (path === "/readyz") {
        return sendJson(res, 503, {
          status: "error",
          checks: { database: "error", redis: "disabled" },
        });
      }
      throw new HttpError(503, "internal_error", "Simulated outage");
    }
    if (path.startsWith("/v1/") && API_KEY && req.headers["x-api-key"] !== API_KEY) {
      throw new HttpError(401, "unauthorized", "Missing or invalid API key");
    }
    return route(req, res, path);
  };

  handle().catch((error: unknown) => {
    if (res.headersSent) {
      res.end();
      return;
    }
    if (error instanceof HttpError) {
      sendError(res, error);
      return;
    }
    console.error("[mock] unhandled error", error);
    sendError(res, new HttpError(500, "internal_error", "Internal server error"));
  });
});

function seed() {
  const fixtures = new URL("./fixtures/", import.meta.url);
  const collection = createCollection(
    "Web platform notes",
    "Short notes on server-sent events, HTTP caching and hybrid retrieval.",
  );
  for (const filename of readdirSync(fixtures)
    .filter((name) => name.endsWith(".md"))
    .sort()) {
    const content = readFileSync(new URL(filename, fixtures));
    const timestamp = now();
    const doc: Doc = {
      id: randomUUID(),
      collection_id: collection.id,
      filename,
      content_type: "text/markdown",
      size_bytes: content.length,
      sha256: createHash("sha256").update(content).digest("hex"),
      status: "ready",
      error: null,
      chunk_count: 0,
      created_at: timestamp,
      updated_at: timestamp,
    };
    state.documents.set(doc.id, doc);
    doc.chunk_count = indexDocument(doc, content);
  }
  console.log(`[mock] seeded collection "${collection.name}" (${collection.id})`);
}

if (process.env.MOCK_SEED === "1") seed();

server.listen(PORT, () => {
  console.log(
    `[mock] rag-service mock listening on http://localhost:${PORT}${API_KEY ? " (API key required)" : ""}`,
  );
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    server.close();
    process.exit(0);
  });
}
