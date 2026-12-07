"use client";

import { useId, useMemo, useState, type FormEvent, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { Select, Textarea } from "@/components/ui/field";
import { ArrowUpIcon, StopIcon } from "@/components/ui/icons";
import { useDocuments } from "@/features/documents/queries";
import { AskInputSchema, LIMITS, SEARCH_MODES, type SearchMode } from "@/lib/api/schemas";
import type { PlacedCitation } from "./answer-reducer";
import { AnswerView, type ActiveCitation } from "./answer-view";
import { SourcesPanel } from "./sources-panel";
import { useHydrated } from "@/lib/use-hydrated";
import { useAsk } from "./use-ask";

const K_OPTIONS = [3, 6, 10, 20] as const;

export function AskPanel({ collectionId }: { collectionId: string }) {
  const { state, ask, cancel } = useAsk(collectionId);
  const hydrated = useHydrated();
  const documents = useDocuments(collectionId);
  const [question, setQuestion] = useState("");
  const [mode, setMode] = useState<SearchMode>("hybrid");
  const [k, setK] = useState<number>(LIMITS.askK.default);
  const [active, setActive] = useState<ActiveCitation | null>(null);
  const questionId = useId();
  const modeId = useId();
  const kId = useId();

  const streaming = state.status === "streaming";
  const readyCount = documents.data?.filter((document) => document.status === "ready").length;
  const parsed = AskInputSchema.safeParse({ question, k, mode });

  const submit = () => {
    if (!parsed.success || streaming || !hydrated) return;
    setActive(null);
    void ask(parsed.data);
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    submit();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter submits, Shift+Enter inserts a newline; never submit mid-IME composition.
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  };

  const allCitations = useMemo(
    () => state.blocks.flatMap((block) => block.citations),
    [state.blocks],
  );
  const activeCitation: PlacedCitation | null = active
    ? (state.blocks[active.blockIndex]?.citations[active.citationIndex] ?? null)
    : null;

  return (
    <div className="space-y-6">
      <form
        onSubmit={onSubmit}
        className="rounded-lg border border-border bg-surface p-3 shadow-xs"
      >
        <label htmlFor={questionId} className="sr-only">
          Question
        </label>
        <Textarea
          id={questionId}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={onKeyDown}
          rows={3}
          disabled={!hydrated}
          maxLength={LIMITS.query.max}
          placeholder="Ask a question about the documents in this collection…"
          className="border-0 px-1 text-[15px] hover:border-0 focus-visible:outline-none"
          aria-describedby={`${questionId}-hint`}
        />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-2">
          <div className="flex items-center gap-2">
            <label htmlFor={modeId} className="text-xs text-fg-muted">
              Retrieval
            </label>
            <Select
              id={modeId}
              value={mode}
              onChange={(event) => setMode(event.target.value as SearchMode)}
              disabled={streaming || !hydrated}
            >
              {SEARCH_MODES.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor={kId} className="text-xs text-fg-muted">
              Sources
            </label>
            <Select
              id={kId}
              value={k}
              onChange={(event) => setK(Number(event.target.value))}
              disabled={streaming || !hydrated}
            >
              {K_OPTIONS.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </Select>
          </div>
          <p id={`${questionId}-hint`} className="hidden text-xs text-fg-subtle md:block">
            Enter to ask · Shift+Enter for a new line
          </p>
          <div className="ml-auto">
            {/* Distinct keys: reusing one <button> would flip it back to type="submit"
                before the click's default action runs, re-submitting the question. */}
            {streaming ? (
              <Button key="stop" variant="secondary" onClick={cancel}>
                <StopIcon className="size-3.5" />
                Stop
              </Button>
            ) : (
              <Button
                key="ask"
                type="submit"
                variant="primary"
                disabled={!parsed.success || !hydrated}
              >
                <ArrowUpIcon className="size-3.5" />
                Ask
              </Button>
            )}
          </div>
        </div>
      </form>

      {readyCount === 0 ? (
        <Callout tone="info" title="No documents are ready yet">
          Upload documents in the Documents tab. Until one is ingested, answers will report that
          nothing relevant was found.
        </Callout>
      ) : null}

      {state.status === "idle" ? (
        <p className="text-sm text-fg-muted">
          Answers are grounded in this collection. Numbered markers link each statement to the
          passage it cites.
        </p>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <AnswerView state={state} active={active} onSelectCitation={setActive} />
          <SourcesPanel
            sources={state.sources}
            citations={allCitations}
            activeCitation={activeCitation}
          />
        </div>
      )}
    </div>
  );
}
