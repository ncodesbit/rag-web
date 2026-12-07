import type { SearchMode } from "@/lib/api/schemas";

/**
 * Query key factory. Keys are hierarchical so one `invalidateQueries` call can target a
 * whole subtree, e.g. `collections.detail(id)` also matches that collection's documents.
 */
export const queryKeys = {
  collections: {
    all: ["collections"] as const,
    list: () => [...queryKeys.collections.all, "list"] as const,
    detail: (collectionId: string) =>
      [...queryKeys.collections.all, "detail", collectionId] as const,
    documents: (collectionId: string) =>
      [...queryKeys.collections.detail(collectionId), "documents"] as const,
    search: (collectionId: string, params: { query: string; mode: SearchMode; k: number }) =>
      [...queryKeys.collections.detail(collectionId), "search", params] as const,
  },
  jobs: {
    detail: (jobId: string) => ["jobs", jobId] as const,
  },
  health: () => ["health"] as const,
};
