/**
 * Runtime mirror of the rag-service HTTP API contract (v1).
 *
 * Every payload that crosses a network boundary (rag-service -> BFF, BFF -> browser,
 * and each SSE event of a streamed answer) is parsed with one of these schemas, so a
 * contract drift fails loudly at the boundary instead of deep inside a component.
 *
 * Enums the UI branches on (document/job status, search mode, provider) are strict.
 * Purely informational strings (model name, stop reason, error codes) are open so an
 * additive backend change does not break the UI.
 */
import { z } from "zod";

/* ------------------------------------------------------------------------------------------------
 * Primitives
 * --------------------------------------------------------------------------------------------- */

export const IdSchema = z.uuid();
/** ISO-8601 timestamp with an explicit offset (the contract specifies UTC). */
export const TimestampSchema = z.iso.datetime({ offset: true });
const Count = z.int().nonnegative();

export const SEARCH_MODES = ["hybrid", "vector", "keyword"] as const;
export const SearchModeSchema = z.enum(SEARCH_MODES);
export type SearchMode = z.infer<typeof SearchModeSchema>;

export const DOCUMENT_STATUSES = ["pending", "processing", "ready", "failed"] as const;
export const DocumentStatusSchema = z.enum(DOCUMENT_STATUSES);
export type DocumentStatus = z.infer<typeof DocumentStatusSchema>;

export const JOB_STATUSES = ["queued", "running", "succeeded", "failed"] as const;
export const JobStatusSchema = z.enum(JOB_STATUSES);
export type JobStatus = z.infer<typeof JobStatusSchema>;

export const PROVIDERS = ["anthropic", "extractive"] as const;
export const ProviderSchema = z.enum(PROVIDERS);
export type Provider = z.infer<typeof ProviderSchema>;

/* ------------------------------------------------------------------------------------------------
 * Limits (mirrors the request validation rules in the contract)
 * --------------------------------------------------------------------------------------------- */

export const LIMITS = {
  collectionName: { min: 1, max: 100 },
  collectionDescription: { max: 500 },
  query: { min: 1, max: 2000 },
  searchK: { min: 1, max: 50, default: 8 },
  askK: { min: 1, max: 20, default: 6 },
  /** Server default for MAX_UPLOAD_BYTES; the deployed value is passed in from env. */
  defaultMaxUploadBytes: 20 * 1024 * 1024,
} as const;

export const ACCEPTED_EXTENSIONS = [".txt", ".md", ".markdown", ".pdf", ".html", ".htm"] as const;
export const ACCEPTED_CONTENT_TYPES = [
  "text/plain",
  "text/markdown",
  "text/x-markdown",
  "application/pdf",
  "text/html",
] as const;

/* ------------------------------------------------------------------------------------------------
 * Errors
 * --------------------------------------------------------------------------------------------- */

export const ErrorEnvelopeSchema = z.object({
  error: z.object({
    code: z.string().min(1),
    message: z.string(),
    details: z.unknown().optional(),
  }),
});
export type ErrorEnvelope = z.infer<typeof ErrorEnvelopeSchema>;

export const DuplicateDocumentDetailsSchema = z.object({ document_id: IdSchema });

/* ------------------------------------------------------------------------------------------------
 * Resources
 * --------------------------------------------------------------------------------------------- */

export const CollectionSchema = z.object({
  id: IdSchema,
  name: z.string(),
  description: z.string().nullable(),
  document_count: Count,
  chunk_count: Count,
  created_at: TimestampSchema,
  updated_at: TimestampSchema,
});
export type Collection = z.infer<typeof CollectionSchema>;

export const CollectionListSchema = z.object({ items: z.array(CollectionSchema) });
export type CollectionList = z.infer<typeof CollectionListSchema>;

export const CreateCollectionInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(LIMITS.collectionName.min, "Name is required")
    .max(LIMITS.collectionName.max, `Name must be at most ${LIMITS.collectionName.max} characters`),
  description: z
    .string()
    .trim()
    .max(
      LIMITS.collectionDescription.max,
      `Description must be at most ${LIMITS.collectionDescription.max} characters`,
    )
    .optional(),
});
export type CreateCollectionInput = z.infer<typeof CreateCollectionInputSchema>;

export const DocumentSchema = z.object({
  id: IdSchema,
  collection_id: IdSchema,
  filename: z.string(),
  content_type: z.string(),
  size_bytes: Count,
  sha256: z.string(),
  status: DocumentStatusSchema,
  error: z.string().nullable(),
  chunk_count: Count,
  created_at: TimestampSchema,
  updated_at: TimestampSchema,
});
export type RagDocument = z.infer<typeof DocumentSchema>;

export const DocumentListSchema = z.object({ items: z.array(DocumentSchema) });
export type DocumentList = z.infer<typeof DocumentListSchema>;

export const JobSchema = z.object({
  id: IdSchema,
  kind: z.literal("ingest_document"),
  status: JobStatusSchema,
  attempts: Count,
  max_attempts: Count,
  last_error: z.string().nullable(),
  document_id: IdSchema.nullable(),
  run_after: TimestampSchema,
  created_at: TimestampSchema,
  updated_at: TimestampSchema,
});
export type Job = z.infer<typeof JobSchema>;

export const UploadResponseSchema = z.object({ document: DocumentSchema, job: JobSchema });
export type UploadResponse = z.infer<typeof UploadResponseSchema>;

/* ------------------------------------------------------------------------------------------------
 * Search
 * --------------------------------------------------------------------------------------------- */

const Rank = z.int().positive();

export const SearchHitSchema = z.object({
  chunk_id: IdSchema,
  document_id: IdSchema,
  filename: z.string(),
  ordinal: Count,
  heading: z.string().nullable(),
  text: z.string(),
  score: z.number(),
  vector_rank: Rank.nullable(),
  keyword_rank: Rank.nullable(),
});
export type SearchHit = z.infer<typeof SearchHitSchema>;

export const SearchRequestSchema = z.object({
  query: z.string().trim().min(LIMITS.query.min).max(LIMITS.query.max),
  k: z.int().min(LIMITS.searchK.min).max(LIMITS.searchK.max).optional(),
  mode: SearchModeSchema.optional(),
});
export type SearchRequest = z.infer<typeof SearchRequestSchema>;

export const SearchResponseSchema = z.object({
  query: z.string(),
  mode: SearchModeSchema,
  results: z.array(SearchHitSchema),
  took_ms: z.number().nonnegative(),
});
export type SearchResponse = z.infer<typeof SearchResponseSchema>;

/* ------------------------------------------------------------------------------------------------
 * Ask
 * --------------------------------------------------------------------------------------------- */

export const CitationSchema = z.object({
  source_index: z.int().nonnegative(),
  chunk_id: IdSchema,
  document_id: IdSchema,
  filename: z.string(),
  cited_text: z.string(),
});
export type Citation = z.infer<typeof CitationSchema>;

export const AnswerBlockSchema = z.object({
  text: z.string(),
  citations: z.array(CitationSchema),
});
export type AnswerBlock = z.infer<typeof AnswerBlockSchema>;

export const AskRequestSchema = z.object({
  question: z.string().trim().min(LIMITS.query.min).max(LIMITS.query.max),
  k: z.int().min(LIMITS.askK.min).max(LIMITS.askK.max).optional(),
  mode: SearchModeSchema.optional(),
  stream: z.boolean().optional(),
});
export type AskRequest = z.infer<typeof AskRequestSchema>;

/** Body the browser sends to the BFF; the BFF always asks rag-service to stream. */
export const AskInputSchema = AskRequestSchema.omit({ stream: true });
export type AskInput = z.infer<typeof AskInputSchema>;

const StopReasonSchema = z.string().nullable();

export const UsageSchema = z.object({
  input_tokens: Count,
  output_tokens: Count,
});
export type Usage = z.infer<typeof UsageSchema>;

/** Non-streaming `/ask` response. Mirrored for completeness; the UI streams. */
export const AskResponseSchema = z.object({
  answer: z.string(),
  blocks: z.array(AnswerBlockSchema),
  sources: z.array(SearchHitSchema),
  provider: ProviderSchema,
  model: z.string().nullable(),
  stop_reason: StopReasonSchema,
});
export type AskResponse = z.infer<typeof AskResponseSchema>;

/* ------------------------------------------------------------------------------------------------
 * Ask: SSE event payloads (`event: <name>` / `data: <json>`)
 * --------------------------------------------------------------------------------------------- */

const BlockIndex = z.int().nonnegative();

export const AskEventSchemas = {
  sources: z.object({ sources: z.array(SearchHitSchema) }),
  block_start: z.object({ index: BlockIndex }),
  delta: z.object({ index: BlockIndex, text: z.string() }),
  citation: z.object({ index: BlockIndex, citation: CitationSchema }),
  done: z.object({
    provider: ProviderSchema,
    model: z.string().nullable(),
    stop_reason: StopReasonSchema,
    usage: UsageSchema.nullable(),
  }),
  error: z.object({ code: z.string(), message: z.string() }),
} as const;

export type AskEventName = keyof typeof AskEventSchemas;
export type AskEvent = {
  [K in AskEventName]: { type: K; data: z.infer<(typeof AskEventSchemas)[K]> };
}[AskEventName];
export type AskDoneData = z.infer<(typeof AskEventSchemas)["done"]>;

/* ------------------------------------------------------------------------------------------------
 * Health
 * --------------------------------------------------------------------------------------------- */

/** rag-service `/readyz` body (both the 200 and the 503 variant). */
export const ReadinessSchema = z.object({
  status: z.string(),
  checks: z.record(z.string(), z.string()),
});
export type Readiness = z.infer<typeof ReadinessSchema>;

/** BFF-only: what `/api/health` returns to the browser. Not part of the rag-service contract. */
export const BackendHealthSchema = z.object({
  status: z.enum(["ready", "degraded", "unreachable"]),
  checks: z.record(z.string(), z.string()).nullable(),
});
export type BackendHealth = z.infer<typeof BackendHealthSchema>;
