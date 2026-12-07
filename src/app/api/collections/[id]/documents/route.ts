import { ApiError, ERROR_CODES } from "@/lib/api/errors";
import { getServerEnv } from "@/lib/server/env";
import { ragService } from "@/lib/server/rag-service";
import { handler, jsonResponse, parseId } from "@/lib/server/route-helpers";

type Context = RouteContext<"/api/collections/[id]/documents">;

/** Allowance for multipart boundaries and part headers on top of the file itself. */
const MULTIPART_OVERHEAD_BYTES = 64 * 1024;
const UPLOAD_TIMEOUT_MS = 5 * 60_000;

export const GET = handler(async (request, context: Context, requestId) => {
  const collectionId = parseId((await context.params).id, "Collection");
  const result = await ragService.listDocuments(collectionId, {
    requestId,
    signal: request.signal,
  });
  return jsonResponse(result.data, { requestId: result.requestId });
});

/**
 * Streams the browser's multipart body straight to rag-service (no buffering in this
 * process). Obviously invalid requests are rejected early; rag-service stays the
 * authority on file type, size and duplicates.
 */
export const POST = handler(async (request, context: Context, requestId) => {
  const collectionId = parseId((await context.params).id, "Collection");

  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("multipart/form-data")) {
    throw new ApiError({
      status: 415,
      code: ERROR_CODES.unsupportedMediaType,
      message: "Upload must be multipart/form-data with a `file` field",
    });
  }

  const { RAG_MAX_UPLOAD_BYTES } = getServerEnv();
  const declaredLength = Number(request.headers.get("content-length"));
  if (
    Number.isFinite(declaredLength) &&
    declaredLength > RAG_MAX_UPLOAD_BYTES + MULTIPART_OVERHEAD_BYTES
  ) {
    throw new ApiError({
      status: 413,
      code: ERROR_CODES.payloadTooLarge,
      message: `Upload exceeds the ${RAG_MAX_UPLOAD_BYTES} byte limit`,
    });
  }

  if (!request.body) {
    throw new ApiError({
      status: 422,
      code: ERROR_CODES.validationError,
      message: "Upload body is empty",
    });
  }

  const result = await ragService.uploadDocument(
    collectionId,
    { body: request.body, contentType },
    { requestId, signal: request.signal, timeoutMs: UPLOAD_TIMEOUT_MS },
  );
  return jsonResponse(result.data, { status: 202, requestId: result.requestId });
});
