import { describe, expect, it } from "vitest";
import { findQuoteRange } from "./highlight";

describe("findQuoteRange", () => {
  const passage = "Run the service with Docker Compose.\nThe API listens on   port 8000.";

  it("finds an exact quote", () => {
    const range = findQuoteRange(passage, "Docker Compose.");
    expect(range && passage.slice(range.start, range.end)).toBe("Docker Compose.");
  });

  it("ignores surrounding whitespace in the quote", () => {
    const range = findQuoteRange(passage, "  Docker Compose.  ");
    expect(range && passage.slice(range.start, range.end)).toBe("Docker Compose.");
  });

  it("matches across differences in whitespace and case, mapping back to the original", () => {
    const range = findQuoteRange(passage, "compose. the api listens on port 8000");
    expect(range && passage.slice(range.start, range.end)).toBe(
      "Compose.\nThe API listens on   port 8000",
    );
  });

  it("keeps offsets aligned when lower-casing changes string length", () => {
    const text = "İstanbul office: open daily.";
    const range = findQuoteRange(text, "office: OPEN daily");
    expect(range && text.slice(range.start, range.end)).toBe("office: open daily");
  });

  it("returns null for missing or empty quotes", () => {
    expect(findQuoteRange(passage, "Kubernetes")).toBeNull();
    expect(findQuoteRange(passage, "   ")).toBeNull();
  });
});
