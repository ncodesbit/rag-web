import "server-only";
import type { z } from "zod";
import { ApiError, ERROR_CODES, isAbortError, isApiError } from "@/lib/api/errors";
import { IdSchema } from "@/lib/api/schemas";

/**
 * Plumbing shared by every `app/api/**` route handler: request IDs, body validation,
 * and mapping failures to the contract's error envelope.
 */

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;

/** Reuses a well-formed incoming `X-Request-ID`, otherwise mints one. */
export function resolveRequestId(request: Request): string {
  const incoming = request.headers.get("x-request-id");
  return incoming && REQUEST_ID_PATTERN.test(incoming) ? incoming : crypto.randomUUID();
}

export function jsonResponse(
  data: unknown,
  init: { status?: number; requestId: string },
): Response {
  return Response.json(data, {
    status: init.status ?? 200,
    headers: { "x-request-id": init.requestId, "cache-control": "no-store" },
  });
}

export function noContentResponse(requestId: string): Response {
  return new Response(null, { status: 204, headers: { "x-request-id": requestId } });
}

/** Nobody will read this response; 499 keeps it out of server-error metrics. */
function clientClosedResponse(requestId: string): Response {
  return new Response(null, { status: 499, headers: { "x-request-id": requestId } });
}

export function errorResponse(error: unknown, requestId: string): Response {
  if (isApiError(error)) {
    const headers: Record<string, string> = {
      "x-request-id": error.requestId ?? requestId,
      "cache-control": "no-store",
    };
    if (error.retryAfterSeconds !== null) headers["retry-after"] = String(error.retryAfterSeconds);
    return Response.json(error.toEnvelope(), { status: error.status, headers });
  }

  if (isAbortError(error)) return clientClosedResponse(requestId);

  console.error(`[rag-web] unhandled error in route handler (request ${requestId})`, error);
  return Response.json(
    { error: { code: ERROR_CODES.internalError, message: "Internal server error", details: null } },
    { status: 500, headers: { "x-request-id": requestId, "cache-control": "no-store" } },
  );
}

/**
 * Path parameters are interpolated into upstream URLs, so only well-formed IDs are
 * forwarded. Anything else is a 404 without touching rag-service.
 */
export function parseId(value: string, resource: string): string {
  const result = IdSchema.safeParse(value);
  if (!result.success) {
    throw new ApiError({
      status: 404,
      code: ERROR_CODES.notFound,
      message: `${resource} not found`,
    });
  }
  return result.data;
}

export async function parseJsonBody<S extends z.ZodType>(
  request: Request,
  schema: S,
): Promise<z.infer<S>> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new ApiError({
      status: 422,
      code: ERROR_CODES.validationError,
      message: "Request body must be valid JSON",
    });
  }
  const result = schema.safeParse(body);
  if (!result.success) {
    const details = result.error.issues.map((issue) => ({
      path: issue.path.join("."),
      message: issue.message,
    }));
    throw new ApiError({
      status: 422,
      code: ERROR_CODES.validationError,
      // One readable line for the UI; `details` keeps the structured issues.
      message: details
        .map(({ path, message }) => (path ? `${path}: ${message}` : message))
        .join("; "),
      details,
    });
  }
  return result.data;
}

/**
 * Wraps a route handler: resolves the request ID, and turns anything thrown into the
 * contract's error envelope with the right status and headers.
 */
export function handler<Context>(
  run: (request: Request, context: Context, requestId: string) => Promise<Response>,
): (request: Request, context: Context) => Promise<Response> {
  return async (request, context) => {
    const requestId = resolveRequestId(request);
    try {
      return await run(request, context, requestId);
    } catch (error) {
      // The browser went away. Next aborts the request signal with its own error type
      // (not an AbortError), and whatever was in flight rejects with that reason.
      if (request.signal.aborted) return clientClosedResponse(requestId);
      return errorResponse(error, requestId);
    }
  };
}
