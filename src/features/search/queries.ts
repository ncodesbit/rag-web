"use client";

import { useQueries } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { SEARCH_MODES, type SearchMode } from "@/lib/api/schemas";
import { queryKeys } from "@/lib/query-keys";

export interface PlaygroundQuery {
  query: string;
  k: number;
}

/** Runs the same query in every retrieval mode, in parallel. */
export function useSearchAcrossModes(collectionId: string, params: PlaygroundQuery | null) {
  return useQueries({
    queries: SEARCH_MODES.map((mode: SearchMode) => ({
      queryKey: queryKeys.collections.search(collectionId, {
        query: params?.query ?? "",
        k: params?.k ?? 0,
        mode,
      }),
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        api.search(collectionId, { query: params?.query ?? "", k: params?.k, mode }, signal),
      enabled: params !== null,
      staleTime: 60_000,
    })),
  });
}
