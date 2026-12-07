export interface TextRange {
  start: number;
  end: number;
}

/**
 * Locates a cited quote inside a source passage.
 *
 * Tries an exact match first, then a match that ignores differences in whitespace and
 * letter case (models and extractors often normalise line breaks), mapping the result
 * back to offsets in the original passage. Returns `null` when the quote is not found.
 */
export function findQuoteRange(passage: string, quote: string): TextRange | null {
  const trimmedQuote = quote.trim();
  if (trimmedQuote === "") return null;

  const exact = passage.indexOf(trimmedQuote);
  if (exact !== -1) return { start: exact, end: exact + trimmedQuote.length };

  const haystack = normalise(passage);
  const needle = normalise(trimmedQuote).text;
  if (needle === "") return null;

  const found = haystack.text.indexOf(needle);
  if (found === -1) return null;

  const start = haystack.offsets[found];
  const last = haystack.offsets[found + needle.length - 1];
  if (start === undefined || last === undefined) return null;
  return { start, end: last + 1 };
}

/** Lower-cases and collapses whitespace runs, remembering each char's original offset. */
function normalise(value: string): { text: string; offsets: number[] } {
  let text = "";
  const offsets: number[] = [];
  let previousWasSpace = true; // drops leading whitespace

  for (let i = 0; i < value.length; i++) {
    const char = value[i] ?? "";
    if (/\s/.test(char)) {
      if (previousWasSpace) continue;
      text += " ";
      offsets.push(i);
      previousWasSpace = true;
    } else {
      // Lower-casing can lengthen a character (e.g. "İ"), so map every output unit.
      const lower = char.toLowerCase();
      text += lower;
      for (let k = 0; k < lower.length; k++) offsets.push(i);
      previousWasSpace = false;
    }
  }
  if (text.endsWith(" ")) {
    text = text.slice(0, -1);
    offsets.pop();
  }
  return { text, offsets };
}
