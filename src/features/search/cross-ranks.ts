import type { SearchHit, SearchMode } from "@/lib/api/schemas";

/** chunk_id -> 1-based position in each mode's displayed results. */
export type RankIndex = Record<SearchMode, ReadonlyMap<string, number>>;

export function buildRankIndex(
  results: Partial<Record<SearchMode, readonly SearchHit[]>>,
): RankIndex {
  const index = (hits: readonly SearchHit[] | undefined) =>
    new Map((hits ?? []).map((hit, position) => [hit.chunk_id, position + 1]));
  return {
    hybrid: index(results.hybrid),
    vector: index(results.vector),
    keyword: index(results.keyword),
  };
}

export interface OtherRank {
  mode: SearchMode;
  /** `null` when the chunk is absent from that mode's list. */
  rank: number | null;
}

/**
 * Where a hit ranks in the other two modes.
 *
 * For hybrid hits the contract's `vector_rank` / `keyword_rank` are used: they are the
 * ranks that went into reciprocal rank fusion, which can be deeper than the `k` results
 * shown in the vector and keyword columns. Other columns cross-reference the displayed
 * lists by chunk ID.
 */
export function otherRanks(hit: SearchHit, mode: SearchMode, index: RankIndex): OtherRank[] {
  switch (mode) {
    case "hybrid":
      return [
        { mode: "vector", rank: hit.vector_rank ?? index.vector.get(hit.chunk_id) ?? null },
        { mode: "keyword", rank: hit.keyword_rank ?? index.keyword.get(hit.chunk_id) ?? null },
      ];
    case "vector":
      return [
        { mode: "keyword", rank: index.keyword.get(hit.chunk_id) ?? null },
        { mode: "hybrid", rank: index.hybrid.get(hit.chunk_id) ?? null },
      ];
    case "keyword":
      return [
        { mode: "vector", rank: index.vector.get(hit.chunk_id) ?? null },
        { mode: "hybrid", rank: index.hybrid.get(hit.chunk_id) ?? null },
      ];
  }
}

/** Number of chunks two result lists have in common. */
export function overlap(a: readonly SearchHit[], b: readonly SearchHit[]): number {
  const ids = new Set(a.map((hit) => hit.chunk_id));
  return b.filter((hit) => ids.has(hit.chunk_id)).length;
}
