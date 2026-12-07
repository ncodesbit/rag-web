import "server-only";
import { z } from "zod";
import { LIMITS } from "@/lib/api/schemas";

/** Empty strings (e.g. `RAG_API_KEY=` in a .env file) mean "not set". */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === "" ? undefined : value), schema.optional());

const httpUrl = z.url({ protocol: /^https?$/, error: "must be an http(s) URL" });

const ServerEnvSchema = z.object({
  /** Base URL of rag-service, e.g. http://localhost:8000. Server-side only. */
  RAG_API_URL: httpUrl.transform((url) => url.replace(/\/+$/, "")),
  /** Sent to rag-service as `X-API-Key`. Never exposed to the browser. */
  RAG_API_KEY: optional(z.string().min(1)),
  /** Public link to rag-service's API docs, shown in the top bar when set. */
  RAG_API_PUBLIC_DOCS_URL: optional(httpUrl),
  /** Upload limit mirrored in the UI; should match rag-service's MAX_UPLOAD_BYTES. */
  RAG_MAX_UPLOAD_BYTES: optional(z.coerce.number().int().positive()).transform(
    (value) => value ?? LIMITS.defaultMaxUploadBytes,
  ),
  /** Timeout for non-streaming calls to rag-service. */
  RAG_API_TIMEOUT_MS: optional(z.coerce.number().int().min(1000).max(300_000)).transform(
    (value) => value ?? 30_000,
  ),
});

export type ServerEnv = z.infer<typeof ServerEnvSchema>;

export class InvalidEnvironmentError extends Error {
  override readonly name = "InvalidEnvironmentError";
}

/** Pure parser, exported for tests. */
export function parseServerEnv(source: Record<string, string | undefined>): ServerEnv {
  const result = ServerEnvSchema.safeParse(source);
  if (!result.success) {
    throw new InvalidEnvironmentError(
      `Invalid rag-web server environment:\n${z.prettifyError(result.error)}\n` +
        "See .env.example for the expected variables.",
    );
  }
  return result.data;
}

let cached: ServerEnv | undefined;

/**
 * Validated server environment. Read at request time (never at build time) so one
 * Docker image can be pointed at different backends. `instrumentation.ts` calls this
 * on boot, so a misconfigured server fails fast instead of on the first request.
 */
export function getServerEnv(): ServerEnv {
  cached ??= parseServerEnv(process.env);
  return cached;
}
