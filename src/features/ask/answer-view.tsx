"use client";

import { Fragment } from "react";
import { Callout } from "@/components/ui/callout";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { ERROR_CODES } from "@/lib/api/errors";
import { formatNumber } from "@/lib/format";
import { citationNumber, type AnswerState } from "./answer-reducer";
import { CitationMarker } from "./citation-marker";
import { segmentBlock } from "./segments";

export interface ActiveCitation {
  blockIndex: number;
  citationIndex: number;
}

export interface AnswerViewProps {
  state: AnswerState;
  active: ActiveCitation | null;
  onSelectCitation: (citation: ActiveCitation | null) => void;
}

function statusMessage(state: AnswerState): string {
  switch (state.status) {
    case "idle":
      return "";
    case "streaming":
      return state.sources === null ? "Retrieving sources" : "Generating answer";
    case "done":
      return "Answer complete";
    case "cancelled":
      return "Answer stopped";
    case "error":
      return `Answer failed: ${state.error?.message ?? "unknown error"}`;
  }
}

export function AnswerView({ state, active, onSelectCitation }: AnswerViewProps) {
  const streaming = state.status === "streaming";
  const hasText = state.blocks.some((block) => block.text.length > 0);

  return (
    <section aria-labelledby="answer-heading" className="min-w-0 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 id="answer-heading" className="text-[13px] font-medium">
          Answer
        </h2>
        <AnswerMeta state={state} />
      </div>

      {state.question ? (
        <p className="border-l-2 border-border pl-3 text-sm text-fg-muted">{state.question}</p>
      ) : null}

      <div
        aria-live="polite"
        aria-busy={streaming}
        className="min-h-16 text-[15px] leading-7 break-words whitespace-pre-wrap text-fg"
        data-testid="answer"
      >
        {state.blocks.map((block, blockIndex) => (
          <span key={blockIndex} data-block={blockIndex}>
            {segmentBlock(block).map((segment, segmentIndex) =>
              segment.kind === "text" ? (
                <Fragment key={segmentIndex}>{segment.text}</Fragment>
              ) : (
                <CitationMarker
                  key={segmentIndex}
                  number={citationNumber(segment.citation)}
                  filename={segment.citation.filename}
                  active={
                    active?.blockIndex === blockIndex &&
                    active.citationIndex === segment.citationIndex
                  }
                  onSelect={() => {
                    const isActive =
                      active?.blockIndex === blockIndex &&
                      active.citationIndex === segment.citationIndex;
                    onSelectCitation(
                      isActive ? null : { blockIndex, citationIndex: segment.citationIndex },
                    );
                  }}
                />
              ),
            )}
          </span>
        ))}
        {streaming && hasText ? (
          <span
            aria-hidden="true"
            className="ml-0.5 inline-block h-4 w-1.5 animate-pulse bg-fg align-text-bottom"
          />
        ) : null}
      </div>

      {streaming && !hasText ? (
        <div className="flex items-center gap-2 text-sm text-fg-muted">
          <Spinner className="size-3.5" />
          {state.sources === null ? "Retrieving sources…" : "Writing answer…"}
          <Skeleton className="ml-2 h-3 w-40" />
        </div>
      ) : null}

      <AnswerNotices state={state} />

      <p role="status" className="sr-only">
        {statusMessage(state)}
      </p>
    </section>
  );
}

function errorTitle(code: string): string {
  switch (code) {
    case ERROR_CODES.llmUnavailable:
      return "Language model unavailable";
    case ERROR_CODES.streamInterrupted:
      return "Connection lost";
    case ERROR_CODES.upstreamUnavailable:
      return "rag-service is unreachable";
    case ERROR_CODES.rateLimited:
      return "Rate limited";
    case "protocol_error":
      return "Unexpected response from rag-service";
    default:
      return "The answer failed";
  }
}

function AnswerMeta({ state }: { state: AnswerState }) {
  if (!state.done) return null;
  const { provider, model, usage } = state.done;
  return (
    <p className="truncate text-xs text-fg-subtle" data-testid="answer-meta">
      {provider}
      {model ? ` · ${model}` : ""}
      {usage
        ? ` · ${formatNumber(usage.input_tokens)} in / ${formatNumber(usage.output_tokens)} out tokens`
        : ""}
    </p>
  );
}

function AnswerNotices({ state }: { state: AnswerState }) {
  const notices: React.ReactNode[] = [];

  if (state.done?.provider === "extractive") {
    notices.push(
      <Callout key="extractive" tone="info" title="Extractive mode">
        rag-service is running without a language model. Each paragraph is a retrieved passage
        quoted verbatim, not a generated answer.
      </Callout>,
    );
  }
  if (state.done?.stop_reason === "refusal") {
    notices.push(
      <Callout key="refusal" tone="warning" title="The model declined to answer">
        It did not produce an answer for this question. Try rephrasing it.
      </Callout>,
    );
  }
  if (state.done?.stop_reason === "max_tokens") {
    notices.push(
      <Callout key="max-tokens" tone="warning" title="Answer truncated">
        The model reached its output limit before finishing.
      </Callout>,
    );
  }
  if (state.status === "cancelled") {
    notices.push(
      <p key="cancelled" className="text-sm text-fg-muted">
        Stopped. {state.blocks.length > 0 ? "Showing the partial answer." : ""}
      </p>,
    );
  }
  if (state.status === "error" && state.error) {
    notices.push(
      <Callout key="error" tone="error" role="alert" title={errorTitle(state.error.code)}>
        <p>{state.error.message}</p>
        {state.error.requestId ? (
          <p className="mt-1 font-mono text-xs opacity-80">Request ID: {state.error.requestId}</p>
        ) : null}
      </Callout>,
    );
  }

  return notices.length > 0 ? <div className="space-y-2">{notices}</div> : null;
}
