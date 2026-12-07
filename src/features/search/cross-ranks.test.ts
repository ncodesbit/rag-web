import { describe, expect, it } from "vitest";
import { IDS, makeHit } from "../../../test/fixtures/contract";
import { buildRankIndex, otherRanks, overlap } from "./cross-ranks";

const a = makeHit({ chunk_id: IDS.chunkA, vector_rank: 3, keyword_rank: 1 });
const b = makeHit({ chunk_id: IDS.chunkB, vector_rank: 1, keyword_rank: null });
const c = makeHit({ chunk_id: IDS.chunkC, vector_rank: null, keyword_rank: null });

const index = buildRankIndex({
  hybrid: [a, b],
  vector: [b, c],
  keyword: [a],
});

describe("cross-mode ranks", () => {
  it("indexes 1-based positions by chunk", () => {
    expect(index.vector.get(IDS.chunkB)).toBe(1);
    expect(index.vector.get(IDS.chunkC)).toBe(2);
    expect(index.keyword.get(IDS.chunkB)).toBeUndefined();
  });

  it("uses the fusion inputs reported by the contract for hybrid hits", () => {
    // Chunk A is not in the displayed vector list, but fusion ranked it 3rd there.
    expect(otherRanks(a, "hybrid", index)).toEqual([
      { mode: "vector", rank: 3 },
      { mode: "keyword", rank: 1 },
    ]);
    expect(otherRanks(b, "hybrid", index)).toEqual([
      { mode: "vector", rank: 1 },
      { mode: "keyword", rank: null },
    ]);
  });

  it("cross-references displayed lists for keyword and vector hits", () => {
    expect(otherRanks(c, "vector", index)).toEqual([
      { mode: "keyword", rank: null },
      { mode: "hybrid", rank: null },
    ]);
    expect(otherRanks(a, "keyword", index)).toEqual([
      { mode: "vector", rank: null },
      { mode: "hybrid", rank: 1 },
    ]);
  });

  it("counts shared chunks between two lists", () => {
    expect(overlap([a, b], [b, c])).toBe(1);
    expect(overlap([a], [])).toBe(0);
  });
});
