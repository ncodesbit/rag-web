import { describe, expect, it } from "vitest";
import {
  formatBytes,
  formatCount,
  formatDuration,
  formatIsoDate,
  formatNumber,
  formatRelativeTime,
  formatScore,
} from "./format";

describe("formatBytes", () => {
  it.each([
    [0, "0 B"],
    [1023, "1023 B"],
    [1024, "1 KiB"],
    [1536, "1.5 KiB"],
    [20 * 1024 * 1024, "20 MiB"],
    [5.25 * 1024 ** 3, "5.3 GiB"],
    [-1, "—"],
    [Number.NaN, "—"],
  ])("%d -> %s", (bytes, expected) => {
    expect(formatBytes(bytes)).toBe(expected);
  });
});

describe("formatRelativeTime", () => {
  const now = Date.parse("2026-12-07T12:00:00Z");
  it.each([
    ["2026-12-07T11:59:30Z", "just now"],
    ["2026-12-07T11:55:00Z", "5 minutes ago"],
    ["2026-12-07T09:00:00Z", "3 hours ago"],
    ["2026-12-06T12:00:00Z", "yesterday"],
    ["2026-11-20T12:00:00Z", "2 weeks ago"],
    ["2025-12-07T12:00:00Z", "last year"],
    ["2026-12-07T14:00:00Z", "in 2 hours"],
    ["not a date", "—"],
  ])("%s -> %s", (iso, expected) => {
    expect(formatRelativeTime(iso, now)).toBe(expected);
  });
});

describe("number formatting", () => {
  it("groups thousands and pluralises", () => {
    expect(formatNumber(1234567)).toBe("1,234,567");
    expect(formatCount(1, "document")).toBe("1 document");
    expect(formatCount(1204, "chunk")).toBe("1,204 chunks");
    expect(formatCount(2, "query", "queries")).toBe("2 queries");
  });

  it("formats durations", () => {
    expect(formatDuration(84.4)).toBe("84 ms");
    expect(formatDuration(1240)).toBe("1.2 s");
  });

  it("uses mode-appropriate precision for scores", () => {
    expect(formatScore("hybrid", 0.032786)).toBe("0.0328");
    expect(formatScore("vector", 0.81234)).toBe("0.812");
    expect(formatScore("keyword", 1.5)).toBe("1.500");
  });

  it("formats server-rendered dates without depending on the timezone", () => {
    expect(formatIsoDate("2026-12-07T23:59:59Z")).toBe("2026-12-07");
  });
});
