"use client";

import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Tooltip } from "@/components/ui/tooltip";
import type { DocumentStatus } from "@/lib/api/schemas";
import { cn } from "@/lib/cn";

const STATUS: Record<DocumentStatus, { label: string; tone: BadgeTone }> = {
  pending: { label: "Pending", tone: "neutral" },
  processing: { label: "Processing", tone: "info" },
  ready: { label: "Ready", tone: "success" },
  failed: { label: "Failed", tone: "error" },
};

export interface StatusBadgeProps {
  status: DocumentStatus;
  /** Ingestion error, shown in a tooltip (and to screen readers) for failed documents. */
  error?: string | null;
}

export function StatusBadge({ status, error }: StatusBadgeProps) {
  const { label, tone } = STATUS[status];
  const badge = (
    <Badge tone={tone}>
      <span
        aria-hidden="true"
        className={cn(
          "size-1.5 rounded-full bg-current",
          status === "processing" && "motion-safe:animate-pulse",
        )}
      />
      {label}
    </Badge>
  );

  if (status !== "failed" || !error) return badge;

  return (
    <Tooltip content={error}>
      <button type="button" className="cursor-help rounded-full">
        {badge}
        <span className="sr-only">: {error}</span>
      </button>
    </Tooltip>
  );
}
