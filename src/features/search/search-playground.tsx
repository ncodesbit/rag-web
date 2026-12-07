"use client";

import { useId, useState, type FormEvent } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { Input, Select } from "@/components/ui/field";
import { SearchIcon } from "@/components/ui/icons";
import { LoadingRegion } from "@/components/ui/loading-region";
import { Skeleton } from "@/components/ui/skeleton";
import {
  LIMITS,
  SEARCH_MODES,
  type SearchHit,
  type SearchMode,
  type SearchResponse,
} from "@/lib/api/schemas";
import { cn } from "@/lib/cn";
import { SCORE_LABELS, formatDuration, formatScore } from "@/lib/format";
import { buildRankIndex, otherRanks, overlap, type RankIndex } from "./cross-ranks";
import { useHydrated } from "@/lib/use-hydrated";
import { useSearchAcrossModes, type PlaygroundQuery } from "./queries";

const K_OPTIONS = [3, 5, 8, 10, 20] as const;

/** Inputs first, then the fusion of both, left to right. */
const COLUMN_ORDER: readonly SearchMode[] = ["keyword", "vector", "hybrid"];

const MODE_INFO: Record<SearchMode, { title: string; description: string }> = {
  keyword: { title: "Keyword", description: "Full-text match, rare terms weighted higher" },
  vector: { title: "Vector", description: "Embedding similarity, ranked by cosine" },
  hybrid: { title: "Hybrid", description: "Reciprocal rank fusion of keyword and vector" },
};

const SHORT: Record<SearchMode, string> = { keyword: "K", vector: "V", hybrid: "H" };

export function SearchPlayground({ collectionId }: { collectionId: string }) {
  const [draft, setDraft] = useState("");
  const [k, setK] = useState<number>(LIMITS.searchK.default);
  const [submitted, setSubmitted] = useState<PlaygroundQuery | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const hydrated = useHydrated();
  const queryId = useId();
  const kId = useId();

  const queries = useSearchAcrossModes(collectionId, submitted);
  const byMode = Object.fromEntries(
    SEARCH_MODES.map((mode, position) => [mode, queries[position]]),
  ) as Record<SearchMode, UseQueryResult<SearchResponse>>;

  const results = Object.fromEntries(
    SEARCH_MODES.map((mode) => [mode, byMode[mode].data?.results]),
  ) as Partial<Record<SearchMode, SearchHit[]>>;
  const rankIndex = buildRankIndex(results);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const query = draft.trim();
    if (query.length < LIMITS.query.min) return;
    setSubmitted({ query, k });
  };

  return (
    <div className="space-y-5">
      <form onSubmit={onSubmit} className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <label htmlFor={queryId} className="sr-only">
          Search query
        </label>
        <div className="relative flex-1">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-fg-subtle" />
          <Input
            id={queryId}
            type="search"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Run one query through keyword, vector and hybrid retrieval…"
            maxLength={LIMITS.query.max}
            disabled={!hydrated}
            className="pl-8"
          />
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor={kId} className="text-xs whitespace-nowrap text-fg-muted">
            Top k
          </label>
          <Select
            id={kId}
            value={k}
            disabled={!hydrated}
            onChange={(event) => {
              const next = Number(event.target.value);
              setK(next);
              setSubmitted((current) => (current ? { ...current, k: next } : current));
            }}
          >
            {K_OPTIONS.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </Select>
          <Button type="submit" variant="primary" disabled={!hydrated || draft.trim().length === 0}>
            Search
          </Button>
        </div>
      </form>

      {submitted === null ? (
        <p className="text-sm text-fg-muted">
          A retrieval playground: the same query runs in every mode side by side. Each hit shows its
          rank and score, plus where the other modes ranked it, so you can see what fusion changes.
        </p>
      ) : (
        <>
          <OverlapSummary results={results} k={submitted.k} />
          <div className="grid gap-4 lg:grid-cols-3" onMouseLeave={() => setHovered(null)}>
            {COLUMN_ORDER.map((mode) => (
              <ResultsColumn
                key={mode}
                mode={mode}
                query={byMode[mode]}
                rankIndex={rankIndex}
                hovered={hovered}
                onHover={setHovered}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function OverlapSummary({
  results,
  k,
}: {
  results: Partial<Record<SearchMode, SearchHit[]>>;
  k: number;
}) {
  const { hybrid, vector, keyword } = results;
  if (!hybrid || !vector || !keyword) return null;
  return (
    <p className="text-xs text-fg-muted" role="status">
      Top {k}: hybrid shares {overlap(hybrid, vector)} of {hybrid.length} results with vector and{" "}
      {overlap(hybrid, keyword)} with keyword; vector and keyword share {overlap(vector, keyword)}.
    </p>
  );
}

function ResultsColumn({
  mode,
  query,
  rankIndex,
  hovered,
  onHover,
}: {
  mode: SearchMode;
  query: UseQueryResult<SearchResponse>;
  rankIndex: RankIndex;
  hovered: string | null;
  onHover: (chunkId: string | null) => void;
}) {
  const headingId = useId();
  const info = MODE_INFO[mode];

  return (
    <section
      aria-labelledby={headingId}
      className="min-w-0 rounded-lg border border-border bg-surface"
      data-mode={mode}
    >
      <header className="border-b border-border px-3 py-2.5">
        <div className="flex items-baseline justify-between gap-2">
          <h3 id={headingId} className="text-[13px] font-semibold">
            {info.title}
          </h3>
          {query.data ? (
            <span className="text-xs text-fg-subtle tabular-nums">
              {query.data.results.length} hits · {formatDuration(query.data.took_ms)}
            </span>
          ) : null}
        </div>
        <p className="text-xs text-fg-subtle">{info.description}</p>
      </header>

      <div className="p-2">
        {query.isPending ? (
          <LoadingRegion label={`Loading ${info.title} results`} className="space-y-2 p-1">
            {Array.from({ length: 3 }, (_, index) => (
              <Skeleton key={index} className="h-20 w-full rounded-md" />
            ))}
          </LoadingRegion>
        ) : query.isError ? (
          <ErrorState
            error={query.error}
            onRetry={() => void query.refetch()}
            retrying={query.isFetching}
          />
        ) : query.data.results.length === 0 ? (
          <p className="px-2 py-6 text-center text-sm text-fg-muted">No results.</p>
        ) : (
          <ol className="space-y-1.5">
            {query.data.results.map((hit, position) => (
              <HitCard
                key={hit.chunk_id}
                hit={hit}
                rank={position + 1}
                mode={mode}
                rankIndex={rankIndex}
                highlighted={hovered === hit.chunk_id}
                onHover={onHover}
              />
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}

function HitCard({
  hit,
  rank,
  mode,
  rankIndex,
  highlighted,
  onHover,
}: {
  hit: SearchHit;
  rank: number;
  mode: SearchMode;
  rankIndex: RankIndex;
  highlighted: boolean;
  onHover: (chunkId: string | null) => void;
}) {
  return (
    <li
      onMouseEnter={() => onHover(hit.chunk_id)}
      className={cn(
        "rounded-md border px-2.5 py-2 transition-colors",
        highlighted ? "border-focus bg-info-bg/60" : "border-transparent hover:bg-surface-hover",
      )}
      data-chunk-id={hit.chunk_id}
    >
      <div className="flex items-baseline gap-2">
        <span className="w-6 shrink-0 font-mono text-xs font-semibold text-fg tabular-nums">
          #{rank}
        </span>
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium" title={hit.filename}>
          {hit.filename}
        </span>
        <span
          className="shrink-0 font-mono text-xs text-fg-muted tabular-nums"
          title={`${SCORE_LABELS[mode]} score`}
        >
          {formatScore(mode, hit.score)}
          <span className="sr-only"> {SCORE_LABELS[mode]} score</span>
        </span>
      </div>
      <p className="truncate pl-8 text-xs text-fg-subtle">
        {hit.heading ?? "No heading"} · chunk {hit.ordinal}
      </p>
      <p className="mt-1 line-clamp-3 pl-8 text-[13px] leading-5 text-fg-muted">{hit.text}</p>
      <ul className="mt-1.5 flex gap-1.5 pl-8" aria-label="Rank in other modes">
        {otherRanks(hit, mode, rankIndex).map((other) => (
          <li
            key={other.mode}
            className={cn(
              "rounded border px-1.5 font-mono text-[11px] tabular-nums",
              other.rank === null
                ? "border-border text-fg-subtle"
                : "border-border-strong text-fg-muted",
            )}
            title={
              other.rank === null
                ? `Not in ${other.mode} results`
                : `Rank ${other.rank} in ${other.mode}${mode === "hybrid" ? " (fusion input)" : ""}`
            }
          >
            <span aria-hidden="true">
              {SHORT[other.mode]} {other.rank === null ? "—" : `#${other.rank}`}
            </span>
            <span className="sr-only">
              {other.mode}: {other.rank === null ? "not ranked" : `rank ${other.rank}`}
            </span>
          </li>
        ))}
      </ul>
    </li>
  );
}
