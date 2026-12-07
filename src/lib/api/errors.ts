import { ErrorEnvelopeSchema, type ErrorEnvelope } from "./schemas";

/**
 * Error codes defined by the rag-service contract, plus the few the BFF and browser
 * client add for failures that never reach rag-service. All of them travel in the
 * same `{ error: { code, message, details } }` envelope.
 */
export const ERROR_CODES = {
  // rag-service
  validationError: "validation_error",
  unauthorized: "unauthorized",
  notFound: "not_found",
  duplicateDocument: "duplicate_document",
  duplicateCollection: "duplicate_collection",
  unsupportedMediaType: "unsupported_media_type",
  payloadTooLarge: "payload_too_large",
  rateLimited: "rate_limited",
  llmUnavailable: "llm_unavailable",
  internalError: "internal_error",
  // BFF (rag-web server)
  upstreamUnavailable: "upstream_unavailable",
  upstreamTimeout: "upstream_timeout",
  badGateway: "bad_gateway",
  // browser client
  networkError: "network_error",
  invalidResponse: "invalid_response",
  streamInterrupted: "stream_interrupted",
} as const;

export type KnownErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

export interface ApiErrorInit {
  status: number;
  code: string;
  message: string;
  details?: unknown;
  requestId?: string | null;
  retryAfterSeconds?: number | null;
}

export class ApiError extends Error {
  override readonly name = "ApiError";
  readonly status: number;
  readonly code: string;
  readonly details: unknown;
  readonly requestId: string | null;
  readonly retryAfterSeconds: number | null;

  constructor(init: ApiErrorInit) {
    super(init.message);
    this.status = init.status;
    this.code = init.code;
    this.details = init.details ?? null;
    this.requestId = init.requestId ?? null;
    this.retryAfterSeconds = init.retryAfterSeconds ?? null;
  }

  toEnvelope(): ErrorEnvelope {
    return { error: { code: this.code, message: this.message, details: this.details } };
  }
}

export function isApiError(value: unknown): value is ApiError {
  return value instanceof ApiError;
}

export function isAbortError(value: unknown): boolean {
  return (
    (value instanceof DOMException || value instanceof Error) &&
    (value.name === "AbortError" || value.name === "TimeoutError")
  );
}

/** `Retry-After` is either delta-seconds or an HTTP date. */
export function parseRetryAfter(value: string | null, now: number = Date.now()): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
  const date = Date.parse(trimmed);
  if (Number.isNaN(date)) return null;
  return Math.max(0, Math.ceil((date - now) / 1000));
}

/**
 * Builds an ApiError from a non-2xx response. Uses the contract's error envelope when the
 * body matches it, otherwise synthesises one so callers only ever handle one shape.
 */
export async function apiErrorFromResponse(
  response: Response,
  fallbackRequestId: string | null = null,
): Promise<ApiError> {
  const requestId = response.headers.get("x-request-id") ?? fallbackRequestId;
  const retryAfterSeconds = parseRetryAfter(response.headers.get("retry-after"));
  const body: unknown = await response.json().catch(() => null);
  const envelope = ErrorEnvelopeSchema.safeParse(body);

  if (envelope.success) {
    return new ApiError({
      status: response.status,
      code: envelope.data.error.code,
      message: envelope.data.error.message,
      details: envelope.data.error.details,
      requestId,
      retryAfterSeconds,
    });
  }

  return new ApiError({
    status: response.status,
    code: response.status >= 500 ? ERROR_CODES.badGateway : ERROR_CODES.invalidResponse,
    message: `Unexpected HTTP ${response.status} response`,
    requestId,
    retryAfterSeconds,
  });
}

export interface ErrorDescription {
  title: string;
  message: string;
  requestId: string | null;
}

/** Human-facing copy for an error, used by every error surface in the UI. */
export function describeError(error: unknown): ErrorDescription {
  if (!isApiError(error)) {
    return {
      title: "Something went wrong",
      message: error instanceof Error ? error.message : "An unexpected error occurred.",
      requestId: null,
    };
  }

  const { requestId } = error;
  switch (error.code) {
    case ERROR_CODES.upstreamUnavailable:
      return {
        title: "rag-service is unreachable",
        message: "The backend did not accept the connection. Check that rag-service is running.",
        requestId,
      };
    case ERROR_CODES.upstreamTimeout:
      return {
        title: "rag-service timed out",
        message: "The backend took too long to respond. Try again in a moment.",
        requestId,
      };
    case ERROR_CODES.unauthorized:
      return {
        title: "Not authorised",
        message: "rag-service rejected the server's API key. Check RAG_API_KEY.",
        requestId,
      };
    case ERROR_CODES.rateLimited:
      return {
        title: "Rate limited",
        message:
          error.retryAfterSeconds !== null
            ? `Too many requests. Try again in ${error.retryAfterSeconds}s.`
            : "Too many requests. Try again shortly.",
        requestId,
      };
    case ERROR_CODES.networkError:
      return {
        title: "Network error",
        message: "Could not reach the rag-web server. Check your connection.",
        requestId,
      };
    case ERROR_CODES.notFound:
      return { title: "Not found", message: error.message, requestId };
    case ERROR_CODES.llmUnavailable:
      return {
        title: "Language model unavailable",
        message: error.message || "The answer provider is unavailable right now.",
        requestId,
      };
    default:
      return {
        title: error.status >= 500 ? "Server error" : "Request failed",
        message: error.message,
        requestId,
      };
  }
}
