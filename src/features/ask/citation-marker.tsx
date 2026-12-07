"use client";

import { cn } from "@/lib/cn";

export interface CitationMarkerProps {
  number: number;
  filename: string;
  active: boolean;
  onSelect: () => void;
}

/** Inline `[n]` marker. Activating it highlights the cited passage in the sources panel. */
export function CitationMarker({ number, filename, active, onSelect }: CitationMarkerProps) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={active}
      aria-controls={`source-${number}`}
      aria-label={`Citation ${number}: ${filename}`}
      className={cn(
        "mx-px inline-flex h-[1.15rem] items-center rounded px-1 align-baseline font-mono text-[11px] leading-none font-semibold whitespace-nowrap transition-colors",
        active
          ? "bg-citation-active-bg text-citation-active-fg"
          : "bg-citation-bg text-citation-fg hover:bg-citation-active-bg hover:text-citation-active-fg",
      )}
    >
      [{number}]
    </button>
  );
}
