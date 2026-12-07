"use client";

import { describeError } from "@/lib/api/errors";
import { Button } from "./button";
import { Callout } from "./callout";

export interface ErrorStateProps {
  error: unknown;
  onRetry?: () => void;
  retrying?: boolean;
  className?: string;
}

/** Inline error with the backend's request ID, for support and log correlation. */
export function ErrorState({ error, onRetry, retrying, className }: ErrorStateProps) {
  const { title, message, requestId } = describeError(error);
  return (
    <Callout
      tone="error"
      role="alert"
      title={title}
      className={className}
      action={
        onRetry ? (
          <Button size="sm" variant="secondary" onClick={onRetry} loading={retrying}>
            Retry
          </Button>
        ) : null
      }
    >
      <p>{message}</p>
      {requestId ? (
        <p className="mt-1 font-mono text-xs opacity-80">Request ID: {requestId}</p>
      ) : null}
    </Callout>
  );
}
