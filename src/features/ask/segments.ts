import type { AnswerBlockState, PlacedCitation } from "./answer-reducer";

export type Segment =
  | { kind: "text"; text: string }
  | { kind: "citation"; citation: PlacedCitation; citationIndex: number };

const WORD_CHAR = /[\p{L}\p{N}_'’-]/u;

function isWordChar(char: string | undefined): boolean {
  return char !== undefined && WORD_CHAR.test(char);
}

/**
 * Where a citation marker is drawn inside its block.
 *
 * Markers go at the text offset where the citation arrived. A citation that arrives
 * before its block has any text (or after the whole block) supports the block as a whole,
 * so it is drawn at the end of the block, trailing the text while it streams. The anchor
 * is then adjusted so a marker never splits a word (moved to the end of the word) and
 * hugs the text it follows rather than the whitespace after it ("fact.[1] Next").
 */
export function markerAnchor(text: string, offset: number): number {
  let anchor = offset <= 0 || offset >= text.length ? text.length : offset;
  if (isWordChar(text[anchor - 1])) {
    while (anchor < text.length && isWordChar(text[anchor])) anchor++;
  }
  while (anchor > 0 && /\s/.test(text[anchor - 1] ?? "")) anchor--;
  return anchor;
}

/** Splits a block into text runs and citation markers, in reading order. */
export function segmentBlock(block: AnswerBlockState): Segment[] {
  const seen = new Set<string>();
  const anchored = block.citations
    .map((citation, citationIndex) => ({
      citation,
      citationIndex,
      anchor: markerAnchor(block.text, citation.offset),
    }))
    // The same source and quote cited twice in one block renders as one marker.
    .filter(({ citation }) => {
      const key = `${citation.source_index}\u0000${citation.cited_text}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    // Stable sort keeps arrival order for markers sharing an anchor.
    .sort((a, b) => a.anchor - b.anchor);

  const segments: Segment[] = [];
  let cursor = 0;
  for (const { citation, citationIndex, anchor } of anchored) {
    if (anchor > cursor) {
      segments.push({ kind: "text", text: block.text.slice(cursor, anchor) });
      cursor = anchor;
    }
    segments.push({ kind: "citation", citation, citationIndex });
  }
  if (cursor < block.text.length) {
    segments.push({ kind: "text", text: block.text.slice(cursor) });
  }
  return segments;
}
