import "server-only";
import type { z } from "zod";
import { ApiError, ERROR_CODES, apiErrorFromResponse, isAbortError } from "@/lib/api/errors";
import {
  CollectionListSchema,
  CollectionSchema,
  DocumentListSchema,
  DocumentSchema,
  JobSchema,
  ReadinessSchema,
  SearchResponseSchema,
  UploadResponseSchema,
  type AskInput,
  type CreateCollectionInput,
  type Readiness,
  type SearchRequest,
} from "@/lib/api/schemas";
import { getServerEnv } from "./env";

/**
 * Typed, server-only client for rag-service.
 *
 * - Holds the API key; nothing in this module is reachable from client bundles.
 * - Validates every JSON response against the contract schemas.
 * - Normalises failures into `ApiError` (contract error envelope, or a BFF-specific code
 *   when rag-service could not be reached or answered with something unexpected).
 * - Propagates `X-Request-ID` in both directions.
 */

export interface CallOptions {
  /** Forwarded as `X-Request-ID`. */
  requestId: string;
  /** Aborts the upstream request (e.g. when the browser disconnects). */
  signal?: AbortSignal;
  /** Overrides RAG_API_TIMEOUT_MS; `null` disables the timeout (streams). */
  timeoutMs?: number | null;
}

export interface Upstream<T> {
  data: T;
  /** Request ID echoed by rag-service, or the one we sent. */
  requestId: string;
}

interface UpstreamInit {
  method: "GET" | "POST" | "DELETE";
  json?: unknown;
  body?: ReadableStream<Uint8Array>;
  headers?: Record<string, string>;
  accept?: string;
}

const id = (value: string) => encodeURIComponent(value);

async function upstreamFetch(
  path: string,
  init: UpstreamInit,
  options: CallOptions,
): Promise<Response> {
  const env = getServerEnv();
  const timeoutMs = options.timeoutMs === undefined ? env.RAG_API_TIMEOUT_MS : options.timeoutMs;
  const timeoutSignal = timeoutMs === null ? null : AbortSignal.timeout(timeoutMs);
  const signals = [options.signal, timeoutSignal].filter((s): s is AbortSignal => s != null);

  const headers: Record<string, string> = {
    accept: init.accept ?? "application/json",
    "x-request-id": options.requestId,
    ...init.headers,
  };
  if (env.RAG_API_KEY) headers["x-api-key"] = env.RAG_API_KEY;

  let body: BodyInit | undefined;
  if (init.json !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(init.json);
  } else if (init.body) {
    body = init.body;
  }

  const requestInit: RequestInit & { duplex?: "half" } = {
    method: init.method,
    headers,
    body,
    signal: signals.length > 0 ? AbortSignal.any(signals) : undefined,
    // Never follow redirects: the API key must only ever be sent to RAG_API_URL.
    redirect: "error",
    cache: "no-store",
  };
  // Required by fetch to send a streaming request body.
  if (init.body) requestInit.duplex = "half";

  try {
    return await fetch(`${env.RAG_API_URL}${path}`, requestInit);
  } catch (error) {
    if (options.signal?.aborted) throw error; // the caller went away; nothing to report
    if (timeoutSignal?.aborted && isAbortError(error)) {
      throw new ApiError({
        status: 504,
        code: ERROR_CODES.upstreamTimeout,
        message: `rag-service did not respond within ${timeoutMs} ms`,
        requestId: options.requestId,
      });
    }
    throw new ApiError({
      status: 503,
      code: ERROR_CODES.upstreamUnavailable,
      message: "Could not connect to rag-service",
      requestId: options.requestId,
    });
  }
}

/** Upstream failure -> ApiError. Non-envelope 5xx bodies become a 502 from the BFF. */
async function upstreamError(response: Response, requestId: string): Promise<ApiError> {
  const error = await apiErrorFromResponse(response, requestId);
  if (error.code === ERROR_CODES.badGateway || error.code === ERROR_CODES.invalidResponse) {
    return new ApiError({
      status: 502,
      code: ERROR_CODES.badGateway,
      message: `rag-service responded with HTTP ${response.status} and no error envelope`,
      requestId: error.requestId,
    });
  }
  return error;
}

function responseRequestId(response: Response, fallback: string): string {
  return response.headers.get("x-request-id") ?? fallback;
}

async function parseJson<S extends z.ZodType>(
  response: Response,
  schema: S,
  requestId: string,
): Promise<z.infer<S>> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new ApiError({
      status: 502,
      code: ERROR_CODES.badGateway,
      message: "rag-service returned a body that is not valid JSON",
      requestId,
    });
  }
  const result = schema.safeParse(body);
  if (!result.success) {
    console.error(`[rag-web] contract mismatch (request ${requestId})`, result.error.issues);
    throw new ApiError({
      status: 502,
      code: ERROR_CODES.badGateway,
      message: "rag-service returned a response that does not match the API contract",
      requestId,
    });
  }
  return result.data;
}

async function requestJson<S extends z.ZodType>(
  path: string,
  init: UpstreamInit,
  schema: S,
  options: CallOptions,
): Promise<Upstream<z.infer<S>>> {
  const response = await upstreamFetch(path, init, options);
  const requestId = responseRequestId(response, options.requestId);
  if (!response.ok) throw await upstreamError(response, requestId);
  return { data: await parseJson(response, schema, requestId), requestId };
}

async function requestNoContent(
  path: string,
  init: UpstreamInit,
  options: CallOptions,
): Promise<Upstream<null>> {
  const response = await upstreamFetch(path, init, options);
  const requestId = responseRequestId(response, options.requestId);
  if (!response.ok) throw await upstreamError(response, requestId);
  await response.body?.cancel();
  return { data: null, requestId };
}

export interface UploadBody {
  body: ReadableStream<Uint8Array>;
  /** Original multipart content type, including its boundary. */
  contentType: string;
}

export const ragService = {
  listCollections: (options: CallOptions) =>
    requestJson("/v1/collections", { method: "GET" }, CollectionListSchema, options),

  createCollection: (input: CreateCollectionInput, options: CallOptions) =>
    requestJson("/v1/collections", { method: "POST", json: input }, CollectionSchema, options),

  getCollection: (collectionId: string, options: CallOptions) =>
    requestJson(
      `/v1/collections/${id(collectionId)}`,
      { method: "GET" },
      CollectionSchema,
      options,
    ),

  deleteCollection: (collectionId: string, options: CallOptions) =>
    requestNoContent(`/v1/collections/${id(collectionId)}`, { method: "DELETE" }, options),

  listDocuments: (collectionId: string, options: CallOptions) =>
    requestJson(
      `/v1/collections/${id(collectionId)}/documents`,
      { method: "GET" },
      DocumentListSchema,
      options,
    ),

  uploadDocument: (collectionId: string, upload: UploadBody, options: CallOptions) =>
    requestJson(
      `/v1/collections/${id(collectionId)}/documents`,
      { method: "POST", body: upload.body, headers: { "content-type": upload.contentType } },
      UploadResponseSchema,
      options,
    ),

  getDocument: (documentId: string, options: CallOptions) =>
    requestJson(`/v1/documents/${id(documentId)}`, { method: "GET" }, DocumentSchema, options),

  deleteDocument: (documentId: string, options: CallOptions) =>
    requestNoContent(`/v1/documents/${id(documentId)}`, { method: "DELETE" }, options),

  getJob: (jobId: string, options: CallOptions) =>
    requestJson(`/v1/jobs/${id(jobId)}`, { method: "GET" }, JobSchema, options),

  search: (collectionId: string, input: SearchRequest, options: CallOptions) =>
    requestJson(
      `/v1/collections/${id(collectionId)}/search`,
      { method: "POST", json: input },
      SearchResponseSchema,
      options,
    ),

  /**
   * Starts a streamed answer and returns the raw upstream response once rag-service has
   * accepted the request. The body is not read here: route handlers pass it through.
   */
  async askStream(
    collectionId: string,
    input: AskInput,
    options: CallOptions,
  ): Promise<Upstream<ReadableStream<Uint8Array>>> {
    const response = await upstreamFetch(
      `/v1/collections/${id(collectionId)}/ask`,
      { method: "POST", json: { ...input, stream: true }, accept: "text/event-stream" },
      { ...options, timeoutMs: null },
    );
    const requestId = responseRequestId(response, options.requestId);
    if (!response.ok) throw await upstreamError(response, requestId);

    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().startsWith("text/event-stream") || !response.body) {
      await response.body?.cancel();
      throw new ApiError({
        status: 502,
        code: ERROR_CODES.badGateway,
        message: `rag-service answered with "${contentType || "no content type"}" instead of an event stream`,
        requestId,
      });
    }
    return { data: response.body, requestId };
  },

  /** `GET /readyz`: 200 and 503 both carry a readiness body. */
  async readiness(options: CallOptions): Promise<Upstream<Readiness> & { ok: boolean }> {
    const response = await upstreamFetch("/readyz", { method: "GET" }, options);
    const requestId = responseRequestId(response, options.requestId);
    if (!response.ok && response.status !== 503) throw await upstreamError(response, requestId);
    return {
      ok: response.ok,
      data: await parseJson(response, ReadinessSchema, requestId),
      requestId,
    };
  },
};

export type RagService = typeof ragService;
