"use client";

import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/cn";
import { useBackendHealth } from "./queries";

const LABELS = {
  ready: "rag-service ready",
  degraded: "rag-service degraded",
  unreachable: "rag-service unreachable",
  unknown: "Checking rag-service",
} as const;

const DOTS = {
  ready: "bg-success-fg",
  degraded: "bg-warning-fg",
  unreachable: "bg-danger-text",
  unknown: "bg-fg-subtle",
} as const;

/** Readiness of the backend, polled every 30 s through the BFF. */
export function BackendStatus() {
  const { data, isError } = useBackendHealth();
  const status = isError ? "unreachable" : (data?.status ?? "unknown");
  const checks = data?.checks ? Object.entries(data.checks) : [];

  return (
    <Tooltip
      side="bottom"
      content={
        checks.length > 0 ? (
          <ul className="space-y-0.5">
            {checks.map(([name, value]) => (
              <li key={name}>
                {name}: {value}
              </li>
            ))}
          </ul>
        ) : (
          LABELS[status]
        )
      }
    >
      <button
        type="button"
        className="flex items-center gap-2 rounded px-1.5 py-1 text-xs text-fg-muted hover:text-fg"
      >
        <span aria-hidden="true" className={cn("size-2 rounded-full", DOTS[status])} />
        <span className="hidden sm:inline">{LABELS[status]}</span>
        <span className="sr-only sm:hidden">{LABELS[status]}</span>
      </button>
    </Tooltip>
  );
}
