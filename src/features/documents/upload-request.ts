import { uploadUrl } from "@/lib/api/client";
import { ApiError, ERROR_CODES, parseRetryAfter } from "@/lib/api/errors";
import { ErrorEnvelopeSchema, UploadResponseSchema, type UploadResponse } from "@/lib/api/schemas";

export interface UploadOptions {
  signal?: AbortSignal;
  /** Fraction of the request body sent, 0..1. */
  onProgress?: (fraction: number) => void;
}

/**
 * Uploads one file as `multipart/form-data`.
 *
 * Uses XMLHttpRequest rather than fetch because upload progress events are not
 * available for fetch request bodies in all supported browsers.
 */
export function uploadDocument(
  collectionId: string,
  file: File,
  { signal, onProgress }: UploadOptions = {},
): Promise<UploadResponse> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Upload aborted", "AbortError"));
      return;
    }

    const xhr = new XMLHttpRequest();
    const form = new FormData();
    form.append("file", file, file.name);

    const onAbort = () => xhr.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    const cleanup = () => signal?.removeEventListener("abort", onAbort);

    xhr.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable && event.total > 0) onProgress?.(event.loaded / event.total);
    });

    xhr.addEventListener("load", () => {
      cleanup();
      const requestId = xhr.getResponseHeader("x-request-id");
      let body: unknown = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        // handled below
      }

      if (xhr.status >= 200 && xhr.status < 300) {
        const parsed = UploadResponseSchema.safeParse(body);
        if (parsed.success) {
          resolve(parsed.data);
        } else {
          reject(
            new ApiError({
              status: xhr.status,
              code: ERROR_CODES.invalidResponse,
              message: "The server returned an unexpected upload response",
              requestId,
            }),
          );
        }
        return;
      }

      const envelope = ErrorEnvelopeSchema.safeParse(body);
      reject(
        new ApiError({
          status: xhr.status,
          code: envelope.success ? envelope.data.error.code : ERROR_CODES.badGateway,
          message: envelope.success
            ? envelope.data.error.message
            : `Upload failed (HTTP ${xhr.status})`,
          details: envelope.success ? envelope.data.error.details : null,
          requestId,
          retryAfterSeconds: parseRetryAfter(xhr.getResponseHeader("retry-after")),
        }),
      );
    });

    xhr.addEventListener("error", () => {
      cleanup();
      reject(
        new ApiError({
          status: 0,
          code: ERROR_CODES.networkError,
          message: "Upload failed: network error",
        }),
      );
    });

    xhr.addEventListener("abort", () => {
      cleanup();
      reject(new DOMException("Upload aborted", "AbortError"));
    });

    xhr.open("POST", uploadUrl(collectionId));
    xhr.setRequestHeader("accept", "application/json");
    xhr.send(form);
  });
}
