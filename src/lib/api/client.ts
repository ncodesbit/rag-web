import type { z } from "zod";
import { ApiError, ERROR_CODES, apiErrorFromResponse, isAbortError } from "./errors";
import {
  BackendHealthSchema,
  CollectionListSchema,
  CollectionSchema,
  DocumentListSchema,
  JobSchema,
  SearchResponseSchema,
  type CreateCollectionInput,
  type SearchRequest,
} from "./schemas";

/**
 * Browser client for the rag-web BFF (`/api/*`). It never talks to rag-service directly
 * and never sees its API key. Every response is validated against the contract schemas.
 */

const BASE = "/api";

async function send(path: string, init: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`${BASE}${path}`, {
      ...init,
      headers: { accept: "application/json", ...init.headers },
    });
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new ApiError({
      status: 0,
      code: ERROR_CODES.networkError,
      message: "Network request failed",
    });
  }
  if (!response.ok) throw await apiErrorFromResponse(response);
  return response;
}

async function getJson<S extends z.ZodType>(
  path: string,
  schema: S,
  init: RequestInit = {},
): Promise<z.infer<S>> {
  const response = await send(path, init);
  const requestId = response.headers.get("x-request-id");
  const body: unknown = await response.json().catch(() => undefined);
  const result = schema.safeParse(body);
  if (!result.success) {
    throw new ApiError({
      status: response.status,
      code: ERROR_CODES.invalidResponse,
      message: "The server returned an unexpected response",
      requestId,
    });
  }
  return result.data;
}

const jsonInit = (method: string, body: unknown, signal?: AbortSignal): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
  signal,
});

const id = (value: string) => encodeURIComponent(value);

export const api = {
  listCollections: (signal?: AbortSignal) =>
    getJson("/collections", CollectionListSchema, { signal }).then((list) => list.items),

  getCollection: (collectionId: string, signal?: AbortSignal) =>
    getJson(`/collections/${id(collectionId)}`, CollectionSchema, { signal }),

  createCollection: (input: CreateCollectionInput) =>
    getJson("/collections", CollectionSchema, jsonInit("POST", input)),

  deleteCollection: async (collectionId: string) => {
    await send(`/collections/${id(collectionId)}`, { method: "DELETE" });
  },

  listDocuments: (collectionId: string, signal?: AbortSignal) =>
    getJson(`/collections/${id(collectionId)}/documents`, DocumentListSchema, { signal }).then(
      (list) => list.items,
    ),

  deleteDocument: async (documentId: string) => {
    await send(`/documents/${id(documentId)}`, { method: "DELETE" });
  },

  getJob: (jobId: string, signal?: AbortSignal) =>
    getJson(`/jobs/${id(jobId)}`, JobSchema, { signal }),

  search: (collectionId: string, input: SearchRequest, signal?: AbortSignal) =>
    getJson(
      `/collections/${id(collectionId)}/search`,
      SearchResponseSchema,
      jsonInit("POST", input, signal),
    ),

  health: (signal?: AbortSignal) => getJson("/health", BackendHealthSchema, { signal }),
};

export const askUrl = (collectionId: string) => `${BASE}/collections/${id(collectionId)}/ask`;
export const uploadUrl = (collectionId: string) =>
  `${BASE}/collections/${id(collectionId)}/documents`;
