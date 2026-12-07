"use client";

import { useEffect, useRef, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import type { SearchHit } from "@/lib/api/schemas";
import { cn } from "@/lib/cn";
import type { PlacedCitation } from "./answer-reducer";
import { findQuoteRange } from "./highlight";

export interface SourcesPanelProps {
  sources: SearchHit[] | null;
  /** Every citation in the answer, used to show which sources were cited. */
  citations: PlacedCitation[];
  /** The citation whose marker is selected. */
  activeCitation: PlacedCitation | null;
}

export function SourcesPanel({ sources, citations, activeCitation }: SourcesPanelProps) {
  const citedCounts = new Map<number, number>();
  for (const citation of citations) {
    citedCounts.set(citation.source_index, (citedCounts.get(citation.source_index) ?? 0) + 1);
  }

  return (
    <section aria-labelledby="sources-heading" className="min-w-0 space-y-3">
      <h2 id="sources-heading" className="text-[13px] font-medium">
        Sources{" "}
        {sources ? (
          <span className="font-normal text-fg-subtle tabular-nums">{sources.length}</span>
        ) : null}
      </h2>

      {sources === null ? (
        <div className="space-y-2" aria-hidden="true">
          {Array.from({ length: 3 }, (_, index) => (
            <Skeleton key={index} className="h-20 w-full rounded-lg" />
          ))}
        </div>
      ) : sources.length === 0 ? (
        <p className="text-sm text-fg-muted">
          No passages in this collection matched the question.
        </p>
      ) : (
        <ol className="space-y-2">
          {sources.map((source, index) => (
            <SourceCard
              key={source.chunk_id}
              number={index + 1}
              source={source}
              citedCount={citedCounts.get(index) ?? 0}
              activeQuote={
                activeCitation?.source_index === index ? activeCitation.cited_text : null
              }
            />
          ))}
        </ol>
      )}
    </section>
  );
}

function SourceCard({
  number,
  source,
  citedCount,
  activeQuote,
}: {
  number: number;
  source: SearchHit;
  citedCount: number;
  activeQuote: string | null;
}) {
  const ref = useRef<HTMLLIElement>(null);
  const [expanded, setExpanded] = useState(false);
  const active = activeQuote !== null;

  useEffect(() => {
    if (!active) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    ref.current?.scrollIntoView({ block: "nearest", behavior: reduceMotion ? "auto" : "smooth" });
  }, [active, activeQuote]);

  const range = activeQuote ? findQuoteRange(source.text, activeQuote) : null;
  const showFull = expanded || active;

  return (
    <li
      ref={ref}
      id={`source-${number}`}
      aria-current={active ? "true" : undefined}
      data-active={active || undefined}
      className={cn(
        "rounded-lg border bg-surface p-3 transition-colors",
        active ? "border-focus ring-2 ring-focus/30" : "border-border",
      )}
    >
      <div className="flex items-start gap-2">
        <span
          className={cn(
            "mt-px inline-flex h-[1.15rem] shrink-0 items-center rounded px-1 font-mono text-[11px] font-semibold",
            active
              ? "bg-citation-active-bg text-citation-active-fg"
              : "bg-citation-bg text-citation-fg",
          )}
        >
          [{number}]
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-medium" title={source.filename}>
            {source.filename}
          </p>
          <p className="truncate text-xs text-fg-subtle">
            {source.heading ?? "No heading"} · chunk {source.ordinal}
            {citedCount > 0 ? ` · cited ${citedCount}×` : ""}
          </p>
        </div>
      </div>

      <p
        className={cn(
          "mt-2 text-[13px] leading-5 whitespace-pre-wrap text-fg-muted",
          !showFull && "line-clamp-4",
        )}
      >
        {range ? (
          <>
            {source.text.slice(0, range.start)}
            <mark className="rounded-sm bg-mark-bg px-0.5 text-mark-fg">
              {source.text.slice(range.start, range.end)}
            </mark>
            {source.text.slice(range.end)}
          </>
        ) : (
          source.text
        )}
      </p>

      {active && !range && activeQuote ? (
        <blockquote className="mt-2 border-l-2 border-border pl-2 text-[13px] text-fg">
          <span className="block text-xs text-fg-subtle">
            Cited text (not found verbatim in this chunk):
          </span>
          {activeQuote}
        </blockquote>
      ) : null}

      {!active && source.text.length > 280 ? (
        <button
          type="button"
          className="mt-1 text-xs font-medium text-link"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? "Show less" : "Show more"}
        </button>
      ) : null}
    </li>
  );
}
