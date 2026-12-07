import type { SearchMode } from "@/lib/api/schemas";

const LOCALE = "en";

const integerFormat = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 0 });

export function formatNumber(value: number): string {
  return integerFormat.format(value);
}

/** `1 document`, `2 documents`, `1,204 chunks`. */
export function formatCount(count: number, singular: string, plural = `${singular}s`): string {
  return `${formatNumber(count)} ${count === 1 ? singular : plural}`;
}

const BYTE_UNITS = ["KiB", "MiB", "GiB", "TiB"] as const;

/** Binary units, matching the contract's MiB-based upload limit. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  let value = bytes;
  let unit: string = "B";
  for (const next of BYTE_UNITS) {
    if (value < 1024) break;
    value /= 1024;
    unit = next;
  }
  const digits = value < 10 ? 1 : 0;
  return `${value.toFixed(digits).replace(/\.0$/, "")} ${unit}`;
}

const relativeFormat = new Intl.RelativeTimeFormat(LOCALE, { numeric: "auto" });

const RELATIVE_STEPS: ReadonlyArray<[Intl.RelativeTimeFormatUnit, number]> = [
  ["second", 60],
  ["minute", 60],
  ["hour", 24],
  ["day", 7],
  ["week", 4.345],
  ["month", 12],
  ["year", Number.POSITIVE_INFINITY],
];

/** `just now`, `5 minutes ago`, `yesterday`, `in 2 hours`. */
export function formatRelativeTime(iso: string, now: number): string {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return "—";
  let delta = (time - now) / 1000;
  if (Math.abs(delta) < 45) return "just now";

  for (const [unit, size] of RELATIVE_STEPS) {
    if (Math.abs(delta) < size) return relativeFormat.format(Math.round(delta), unit);
    delta /= size;
  }
  return relativeFormat.format(Math.round(delta), "year");
}

const dateTimeFormat = new Intl.DateTimeFormat(LOCALE, {
  dateStyle: "medium",
  timeStyle: "short",
});

/** Absolute local date and time, e.g. for tooltips. */
export function formatDateTime(iso: string): string {
  const time = Date.parse(iso);
  return Number.isNaN(time) ? "—" : dateTimeFormat.format(time);
}

/** Stable, timezone-independent date used for server-rendered timestamps. */
export function formatIsoDate(iso: string): string {
  return iso.slice(0, 10);
}

export function formatDuration(milliseconds: number): string {
  if (milliseconds < 1000) return `${Math.round(milliseconds)} ms`;
  return `${(milliseconds / 1000).toFixed(1)} s`;
}

/**
 * Scores are not comparable across modes: RRF scores (hybrid) are small fractions,
 * cosine similarity is 0..1 and the keyword score (a sum of term IDFs) is unbounded.
 * Precision is chosen per mode.
 */
export function formatScore(mode: SearchMode, score: number): string {
  return score.toFixed(mode === "hybrid" ? 4 : 3);
}

export const SCORE_LABELS: Record<SearchMode, string> = {
  hybrid: "RRF",
  vector: "cosine",
  keyword: "IDF",
};
