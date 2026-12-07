import { describe, expect, it } from "vitest";
import { makeCitation } from "../../../test/fixtures/contract";
import type { AnswerBlockState } from "./answer-reducer";
import { markerAnchor, segmentBlock } from "./segments";

describe("markerAnchor", () => {
  const text = "Docker works. Ports differ.";

  it("puts citations that arrived before any text at the end of the block", () => {
    expect(markerAnchor(text, 0)).toBe(text.length);
  });

  it("keeps an offset that falls between words", () => {
    expect(markerAnchor(text, 13)).toBe(13); // right after "works."
  });

  it("moves an offset inside a word to the end of that word", () => {
    expect(markerAnchor(text, 2)).toBe(6); // "Do|cker" -> "Docker|"
  });

  it("hugs the preceding text instead of trailing whitespace", () => {
    expect(markerAnchor("Fact one. ", 10)).toBe(9);
    expect(markerAnchor(text, 14)).toBe(13);
  });

  it("handles an empty block", () => {
    expect(markerAnchor("", 0)).toBe(0);
  });
});

describe("segmentBlock", () => {
  const citation = (sourceIndex: number, offset: number, citedText = `quote ${sourceIndex}`) => ({
    ...makeCitation({ source_index: sourceIndex, cited_text: citedText }),
    offset,
  });

  it("returns plain text when there are no citations", () => {
    expect(segmentBlock({ text: "Hello", citations: [] })).toEqual([
      { kind: "text", text: "Hello" },
    ]);
  });

  it("interleaves markers at their anchors, in reading order", () => {
    const block: AnswerBlockState = {
      text: "First fact. Second fact.",
      citations: [citation(1, 24), citation(0, 11)],
    };
    expect(segmentBlock(block)).toEqual([
      { kind: "text", text: "First fact." },
      { kind: "citation", citation: block.citations[1], citationIndex: 1 },
      { kind: "text", text: " Second fact." },
      { kind: "citation", citation: block.citations[0], citationIndex: 0 },
    ]);
  });

  it("keeps arrival order for markers that share an anchor", () => {
    const block: AnswerBlockState = { text: "Claim.", citations: [citation(2, 0), citation(0, 0)] };
    const markers = segmentBlock(block).filter((segment) => segment.kind === "citation");
    expect(
      markers.map((segment) => segment.kind === "citation" && segment.citation.source_index),
    ).toEqual([2, 0]);
  });

  it("renders an identical citation only once", () => {
    const block: AnswerBlockState = { text: "Claim.", citations: [citation(0, 6), citation(0, 6)] };
    expect(segmentBlock(block).filter((segment) => segment.kind === "citation")).toHaveLength(1);
  });

  it("keeps distinct quotes from the same source as separate markers", () => {
    const block: AnswerBlockState = {
      text: "Claim.",
      citations: [citation(0, 6, "one"), citation(0, 6, "two")],
    };
    expect(segmentBlock(block).filter((segment) => segment.kind === "citation")).toHaveLength(2);
  });
});
